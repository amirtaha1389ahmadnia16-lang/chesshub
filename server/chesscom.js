/**
 * آداپتور Chess.com — PubAPI رسمی (بدون احراز هویت).
 * آرشیو ماه‌ها صعودی است؛ از جدیدترین ماه به عقب جارو تا ۱۰ بازی استاندارد.
 * URL پایه با CHESSCOM_API_BASE قابل override (proxy با IP تمیز / تست).
 */
import { PlatformError, safeFetch, fetchWithRetry, readBodyWithLimit } from './platform.js';
import { safeUpstreamBase } from './security.js';

const DEFAULT_BASE = 'https://api.chess.com/pub/player';
const MAX_MONTHS_SCANNED = 6;

export const CHESSCOM_UA = `ChessHub2.0/2.0.0 (analysis tool; contact: ${
  process.env.CHESSHUB_CONTACT || 'contact@chesshub.invalid'
})`;

export const chesscomAdapter = {
  id: 'chesscom',

  async fetchRecentStandardGames(username, limit, opts = {}) {
    const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    const base = safeUpstreamBase(process.env.CHESSCOM_API_BASE, DEFAULT_BASE);
    if (!base) throw new PlatformError('UPSTREAM_ERROR', 502, 'پیکربندی آدرس پلتفرم نامعتبر است.');

    const headers = { 'User-Agent': CHESSCOM_UA, Accept: 'application/json' };
    // چالش Cloudflare روی IP دیتاسنتر متناوب است → تلاش مجدد برای 403/429/5xx
    const archivesFetch = await fetchWithRetry(
      `${base}/${encodeURIComponent(username)}/games/archives`,
      headers,
      fetchImpl,
      { retries: 2, baseDelayMs: opts.retryBaseMs ?? 700, delayFn: opts.delayFn }
    );
    const archivesRes = archivesFetch.res;
    if (archivesRes.status === 404) {
      throw new PlatformError('PLATFORM_USER_NOT_FOUND', 404, 'کاربر در Chess.com یافت نشد.');
    }
    if (!archivesRes.ok) {
      throw new PlatformError('UPSTREAM_ERROR', 502, `پاسخ غیرمنتظره Chess.com (${archivesRes.status}).`);
    }
    let archives;
    try {
      archives = JSON.parse(await readBodyWithLimit(archivesRes)).archives;
    } catch (e) {
      if (e instanceof PlatformError) throw e;
      throw new PlatformError('UPSTREAM_ERROR', 502, 'پاسخ Chess.com قابل تجزیه نبود.');
    }
    if (!Array.isArray(archives) || archives.length === 0) {
      return { games: [], skippedNonStandard: 0, upstreamRequests: 1 };
    }

    const games = [];
    let skippedNonStandard = 0;
    let requests = archivesFetch.attempts;
    const months = archives.slice(-MAX_MONTHS_SCANNED).reverse(); // صعودی → جدیدترین آخر

    for (const monthUrl of months) {
      if (games.length >= limit) break;
      const res = await safeFetch(monthUrl, headers, fetchImpl);
      requests++;
      if (!res.ok) continue;
      let json;
      try {
        json = JSON.parse(await readBodyWithLimit(res));
      } catch (e) {
        if (e instanceof PlatformError) throw e;
        continue;
      }
      const monthGames = json.games ?? [];
      const standard = monthGames.filter((g) => g.rules === 'chess' && typeof g.pgn === 'string' && g.pgn.length > 0);
      skippedNonStandard += monthGames.length - standard.length;
      for (let i = standard.length - 1; i >= 0 && games.length < limit; i--) {
        const g = standard[i];
        games.push({
          id: g.uuid ?? g.url,
          url: g.url,
          pgn: g.pgn,
          playedAt: new Date((g.end_time ?? 0) * 1000),
          timeClass: g.time_class ?? 'unknown',
          timeControl: String(g.time_control ?? '-'),
          rated: g.rated === true,
        });
      }
    }

    return { games, skippedNonStandard, upstreamRequests: requests };
  },
};
