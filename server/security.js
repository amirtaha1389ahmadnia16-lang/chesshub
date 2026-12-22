/**
 * امنیت — اعتبارسنجی ورودی، محدودیت حجم، مسیرهای استاتیک امن (§9 الزامات).
 */

export const USERNAME_RULES = {
  chesscom: { min: 2, max: 30, pattern: /^[A-Za-z0-9_-]+$/, label: '۲ تا ۳۰ کاراکتر؛ فقط حروف انگلیسی، عدد، خط تیره و زیرخط' },
  lichess: { min: 2, max: 25, pattern: /^[A-Za-z0-9_-]+$/, label: '۲ تا ۲۵ کاراکتر؛ فقط حروف انگلیسی، عدد، خط تیره و زیرخط' },
};

export function validateUsername(platform, username) {
  const rules = USERNAME_RULES[platform];
  if (!rules) return { ok: false, message: 'پلتفرم پشتیبانی نمی‌شود.' };
  if (typeof username !== 'string' || !rules.pattern.test(username) || username.length < rules.min || username.length > rules.max) {
    return { ok: false, message: rules.label };
  }
  return { ok: true };
}

/** حذف مسیر خطرناک: بدون «..»، بدون decode دوم، مسیر نهایی داخل ریشه */
export function safeStaticPath(rootDir, urlPath) {
  if (typeof urlPath !== 'string') return null;
  if (urlPath.includes('\0') || urlPath.includes('..') || urlPath.includes('\\')) return null;
  const clean = urlPath.replace(/^\/+/, '');
  const abs = resolve(rootDir, clean);
  const rootN = resolve(rootDir);
  if (abs !== rootN && !abs.startsWith(rootN + sep)) return null;
  return abs;
}

import { resolve, sep } from 'node:path';

export const MAX_URL_LENGTH = 2048;

/** URL پایه upstream — فقط http/https بدون credentials (ضد SSRF) */
export function safeUpstreamBase(raw, fallback) {
  const base = raw || fallback;
  try {
    const u = new URL(base);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return base.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export const ERROR_MESSAGES_FA = {
  VALIDATION_ERROR: 'اطلاعات ارسال‌شده معتبر نیست.',
  NOT_FOUND: 'مورد درخواستی پیدا نشد.',
  RATE_LIMITED: 'درخواست‌های بیش از حد. کمی بعد دوباره تلاش کنید.',
  INTERNAL_ERROR: 'خطای غیرمنتظره رخ داد. بعداً تلاش کنید.',
  PLATFORM_USER_NOT_FOUND: 'کاربری با این نام در این پلتفرم پیدا نشد.',
  UPSTREAM_ERROR: 'دریافت اطلاعات از پلتفرم با خطا مواجه شد. بعداً تلاش کنید.',
  NO_ANALYZABLE_GAMES: 'بازی استاندارد قابل تحلیلی برای این کاربر پیدا نشد.',
};

/**
 * IP کلاینت — فقط اگر پشت proxy مطمئن هستیم (TRUST_PROXY=1 یا روی Render) هدر x-forwarded-for خوانده می‌شود.
 * از «آخرین» مقدار استفاده می‌شود (همان که proxy خودمان افزوده)؛ مقدارهای اول را کلاینت می‌تواند جعل کند.
 * بدون proxy، هدر کاملاً نادیده گرفته می‌شود → دور زدن rate-limit با هدر جعلی ممکن نیست.
 */
export const TRUST_PROXY = process.env.TRUST_PROXY === '1' || Boolean(process.env.RENDER);
export function clientIp(req) {
  if (TRUST_PROXY) {
    const parts = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}
