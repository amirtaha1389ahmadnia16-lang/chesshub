/**
 * محدودیت درخواست‌ها — پنجره ثابت در حافظه، کلید IP+مسیر (ضد سوءاستفاده از API).
 */
export class RateLimiter {
  /**
   * @param rules [{ match: (method,path)=>bool, max, windowMs }]
   */
  constructor(rules) {
    this.rules = rules;
    this.hits = new Map(); // key → { count, resetAt }
  }

  check(ip, method, path, now = Date.now()) {
    const rule = this.rules.find((r) => r.match(method, path));
    if (!rule) return { allowed: true };
    const key = `${ip}|${rule.name}`;
    let entry = this.hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + rule.windowMs };
      this.hits.set(key, entry);
    }
    entry.count++;
    // پاکسازی دوره‌ای سبک
    if (this.hits.size > 5000) {
      for (const [k, v] of this.hits) if (now > v.resetAt) this.hits.delete(k);
    }
    if (entry.count > rule.max) {
      return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
    }
    return { allowed: true };
  }
}

export const AUTH_RATE_RULES = [
  // مسیرهای حساس احراز هویت — سخت‌گیرانه‌تر از API عمومی (ضد brute-force)
  { name: 'auth-login', match: (_m, p) => p === '/api/v1/auth/login', max: 30, windowMs: 15 * 60_000 },
  { name: 'auth-register', match: (_m, p) => p === '/api/v1/auth/register', max: 20, windowMs: 60 * 60_000 },
  // GET /me فقط توکن را تأیید می‌کند و هر بار جابجایی بین صفحات ۲ بار صدا زده
  // می‌شود — سقف ۳۰ کاربر عادی را بیرون می‌انداخت (429 → «از حساب افتادم»)
  { name: 'auth-me', match: (m, p) => m === 'GET' && p === '/api/v1/auth/me', max: 400, windowMs: 15 * 60_000 },
  { name: 'auth-other', match: (_m, p) => p.startsWith('/api/v1/auth/'), max: 30, windowMs: 15 * 60_000 },
];

export const DEFAULT_RATE_RULES = [
  // ذخیرهٔ مرور اشتراکی تا ۲ مگابایت می‌نویسد؛ سخت‌گیرانه‌تر از API عمومی
  { name: 'reviews-post', match: (m, p) => m === 'POST' && p === '/api/v1/reviews', max: 20, windowMs: 60 * 60_000 },
  { name: 'community-post', match: (m, p) => m === 'POST' && (p === '/api/community/publish' || p === '/api/rush/records'), max: 60, windowMs: 10 * 60_000 },
  { name: 'games', match: (_m, p) => p.startsWith('/api/v1/games/'), max: 10, windowMs: 60_000 },
  { name: 'api', match: (_m, p) => p.startsWith('/api/'), max: 120, windowMs: 60_000 },
];
