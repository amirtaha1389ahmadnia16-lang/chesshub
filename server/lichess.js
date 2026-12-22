/**
 * آداپتور Lichess — مقاوم و حرفه‌ای.
 *
 * رفتار شناخته‌شده upstream (lichess-org/api#667 + لبه Cloudflare): endpoint
 * `GET /api/games/user/{u}` برای کاربر موجود گاهی 404 می‌دهد و چند لحظه بعد 200.
 * راهبرد این آداپتور:
 *   1) پروفایل `GET /api/user/{u}` — وجود واقعی کاربر را قطعی می‌کند (404 → کاربر ناموجود).
 *   2) NDJSON رسمی با تلاش مجدد (backoff نمایی) برای 404/429/5xx.
 *   3) فرمت جایگزین: همان مسیر با `Accept: application/x-chess-pgn` (PGN stream).
 *   4) اگر همه شکست خورد و کاربر موجود بود → UPSTREAM_ERROR با پیام شفاف درباره باگ لیکس.
 * URL پایه با LICHESS_API_BASE قابل override (proxy / تست).
 */
import { PlatformError, safeFetch, fetchWithRetry, readBodyWithLimit } from './platform.js';
import { safeUpstreamBase } from './security.js';
import { parseHeaders } from './pgn.js';

const DEFAULT_BASE = 'https://lichess.org/api/games/user';
const KNOWN_BUG_FA =
  'سرویس فهرست بازی‌های Lichess موقتاً پاسخ نمی‌دهد (خطای شناخته‌شده سرورهای Lichess). حساب شما وجود دارد؛ چند لحظه بعد دوباره تلاش کنید.';

function apiRoot(base) {
  return base.replace(/\/games\/user\/?$/, '');
}

/** دسته‌بندی سرعت از متن Event/TimeControl در PGN استریم */
function speedFromPgnHeaders(headers) {
  const hay = `${headers.Event ?? ''} ${headers.TimeControl ?? ''}`.toLowerCase();
  if (hay.includes('bullet') || /(^|[^0-9])t?60(\+0)?(?![0-9])/.test(headers.TimeControl ?? '')) return 'bullet';
  if (hay.includes('blitz')) return 'blitz';
  if (hay.includes('rapid')) return 'rapid';
  if (hay.includes('classical')) return 'classical';
  const tc = String(headers.TimeControl ?? '');
  const m = tc.match(/^(\d+)(?:\+(\d+))?/);
  if (m) {
    const budget = Number(m[1]) + 40 * Number(m[2] ?? 0);
    if (budget < 180) return 'bullet';
    if (budget < 480) return 'blitz';
    if (budget < 1500) return 'rapid';
    return 'classical';
  }
  if (tc === '-' || tc === '') return 'correspondence';
  return 'unknown';
}

/** تجزیه استریم PGN چندبازی به بازی‌های خام هم‌شکل NDJSON */
function parsePgnStream(text, limit) {
  const games = [];
  const blocks = text.split(/\n\s*\n(?=\[Event\s)/);
  for (const block of blocks) {
    const headers = parseHeaders(block);
    const site = headers.Site ?? '';
    const id = site.match(/([A-Za-z0-9]{8})\/?$/) ?? null;
    if (!id || !block.includes('[')) continue;
    const dateStr = `${headers.UTCDate ?? headers.Date ?? ''} ${headers.UTCTime ?? '00:00:00'}`.trim();
    let playedAt = new Date(0);
    if (/\d{4}\.\d{2}\.\d{2}/.test(dateStr)) {
      const iso = dateStr.replace(/\./g, '-').replace(' ', 'T');
      const parsed = new Date(`${iso}Z`);
      if (!Number.isNaN(parsed.getTime())) playedAt = parsed;
    }
    games.push({
      id: id[1],
      url: site || `https://lichess.org/${id[1]}`,
      pgn: block.trim(),
      playedAt: Number.isNaN(playedAt.getTime()) ? new Date(0) : playedAt,
      timeClass: speedFromPgnHeaders(headers),
      timeControl: headers.TimeControl ?? '-',
      rated: (headers.Event ?? '').toLowerCase().includes('rated'),
    });
    if (games.length >= limit) break;
  }
  return games;
}

export const lichessAdapter = {
  id: 'lichess',

  async fetchRecentStandardGames(username, limit, opts = {}) {
    const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    const retryOpts = { baseDelayMs: opts.retryBaseMs ?? 700, retries: 2, delayFn: opts.delayFn };
    const base = safeUpstreamBase(process.env.LICHESS_API_BASE, DEFAULT_BASE);
    if (!base) throw new PlatformError('UPSTREAM_ERROR', 502, 'پیکربندی آدرس پلتفرم نامعتبر است.');
    const root = apiRoot(base);
    const enc = encodeURIComponent(username);

    let upstreamRequests = 0;

    // ۱) پروفایل — ابهام «کاربر ناموجود یا باگ لیست» را برطرف می‌کند
    const profile = await safeFetch(`${root}/user/${enc}`, { Accept: 'application/json' }, fetchImpl);
    upstreamRequests++;
    if (profile.status === 404) {
      throw new PlatformError('PLATFORM_USER_NOT_FOUND', 404, 'کاربر در Lichess یافت نشد.');
    }
    if (!profile.ok) {
      throw new PlatformError('UPSTREAM_ERROR', 502, `پاسخ غیرمنتظره Lichess (${profile.status}).`);
    }

    // ۲) NDJSON رسمی با تلاش مجدد (404 متناوب = باگ شناخته‌شده → تلاش مجدد)
    const max = Math.min(Math.max(limit * 3, 15), 60);
    const ndjsonUrl = `${base}/${enc}?max=${max}&pgnInJson=true&moves=true&tags=true&clocks=false&evals=false&opening=false`;
    const nd = await fetchWithRetry(ndjsonUrl, { Accept: 'application/x-ndjson' }, fetchImpl, {
      ...retryOpts,
      retryOn404: true,
    });
    upstreamRequests += nd.attempts;

    const games = [];
    let skippedNonStandard = 0;
    if (nd.res.ok) {
      const body = await readBodyWithLimit(nd.res);
      for (const line of body.split('\n')) {
        if (!line.trim()) continue;
        let json;
        try {
          json = JSON.parse(line);
        } catch {
          skippedNonStandard++;
          continue;
        }
        // فیلد variant در نسخه‌های مختلف API ممکن است غایب باشد → پیش‌فرض استاندارد
        const variant = json.variant?.key ?? 'standard';
        if (variant !== 'standard' || typeof json.pgn !== 'string' || json.pgn.length === 0) {
          skippedNonStandard++;
          continue;
        }
        games.push({
          id: json.id,
          url: `https://lichess.org/${json.id}`,
          pgn: json.pgn,
          playedAt: new Date(json.createdAt ?? 0),
          timeClass: json.speed ?? 'unknown',
          timeControl: `${json.clock?.initial ?? 0}+${json.clock?.increment ?? 0}`,
          rated: json.rated === true,
        });
        if (games.length >= limit) break;
      }
    }

    // ۳) فرمت جایگزین: استریم PGN — وقتی NDJSON پاسخ نداد یا بازی‌ای نداد
    if (!nd.res.ok || games.length === 0) {
      const pgnUrl = `${base}/${enc}?max=${Math.min(max, 30)}`;
      const ps = await fetchWithRetry(pgnUrl, { Accept: 'application/x-chess-pgn' }, fetchImpl, {
        ...retryOpts,
        retryOn404: true,
        baseDelayMs: retryOpts.baseDelayMs,
      });
      upstreamRequests += ps.attempts;
      if (ps.res.ok) {
        const text = await readBodyWithLimit(ps.res);
        const streamGames = parsePgnStream(text, limit);
        if (streamGames.length > 0) {
          return { games: streamGames, skippedNonStandard: 0, upstreamRequests };
        }
      }
    }

    // ۴) نتیجه یا خطای شفاف (NDJSON قوی‌ترین منبع است؛ خالی بودنش → games.js پیام NO_ANALYZABLE می‌دهد)
    if (!nd.res.ok) {
      if (nd.res.status === 404) {
        // کاربر موجود است (پروفایل 200) ولی لیست بازی 404 → باگ شناخته‌شده لیکس
        throw new PlatformError('UPSTREAM_ERROR', 503, KNOWN_BUG_FA);
      }
      throw new PlatformError('UPSTREAM_ERROR', 502, `پاسخ غیرمنتظره Lichess (${nd.res.status}).`);
    }

    return { games, skippedNonStandard, upstreamRequests };
  },
};
