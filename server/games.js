/**
 * سرویس بازی‌ها — هماهنگی آداپتور + نرمال‌سازی PGN با هسته قوانین داخلی + کش TTL.
 */
import { chesscomAdapter } from './chesscom.js';
import { lichessAdapter } from './lichess.js';
import { PlatformError } from './platform.js';
import { validateUsername } from './security.js';
import { parseAndReplay } from './pgn.js';
import { TtlCache } from './cache.js';

export const MAX_GAMES = 10;
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 50;
const gamesCache = new TtlCache(CACHE_TTL_MS, CACHE_MAX_ENTRIES);

const ADAPTERS = { chesscom: chesscomAdapter, lichess: lichessAdapter };
const VALID_RESULTS = ['1-0', '0-1', '1/2-1/2'];

function normalizeTimeClass(tc) {
  return ['bullet', 'blitz', 'rapid', 'classical', 'daily'].includes(tc) ? tc : 'unknown';
}

/**
 * پردازش PGN و استخراج هویت بازیکن، رنگ، نتیجه و حرکت‌ها (UCI/SAN/FEN).
 * null = غیرقابل تحلیل (خراب/ناقص/بدون بازیکن/شروع غیراستاندارد) — شمرده می‌شود.
 */
export function normalizeGame(raw, username, platform) {
  let headers, result, sans, uci, fens;
  try {
    const parsed = parseAndReplay(raw.pgn);
    headers = parsed.headers;
    result = parsed.result;
    sans = parsed.sans;
    uci = parsed.uci;
    fens = parsed.fens;
  } catch {
    return null; // PGN خراب
  }

  // بازی با موقعیت شروع غیراستاندارد — خارج از محدوده v1
  if (headers.SetUp === '1' || headers.FEN) return null;

  const wanted = username.toLowerCase();
  const white = (headers.White ?? '').toLowerCase();
  const black = (headers.Black ?? '').toLowerCase();
  const playerColor = white === wanted ? 'white' : black === wanted ? 'black' : null;
  if (playerColor === null) return null;

  if (!VALID_RESULTS.includes(result)) return null; // در جریان / بدون نتیجه

  const whiteWins = result === '1-0';
  const playerResult =
    result === '1/2-1/2' ? 'draw' : playerColor === 'white' === whiteWins ? 'win' : 'loss';

  return {
    id: raw.id,
    platform,
    url: raw.url,
    playedAt: raw.playedAt.toISOString(),
    timeClass: normalizeTimeClass(raw.timeClass),
    timeControl: headers.TimeControl ?? raw.timeControl,
    rated: raw.rated,
    playerColor,
    playerUsername: username,
    opponentUsername: playerColor === 'white' ? (headers.Black ?? '?') : (headers.White ?? '?'),
    result: playerResult,
    rawResult: result,
    moves: uci,
    sans,
    fens,
  };
}

export async function getRecentGames(platform, username, opts = {}) {
  const cacheKey = `${platform}:${username.toLowerCase()}`;
  const cached = gamesCache.get(cacheKey);
  if (cached) return { ...cached, fromCache: true };

  const validation = validateUsername(platform, username);
  if (!validation.ok) {
    throw new PlatformError('VALIDATION_ERROR', 400, validation.message);
  }

  const adapter = ADAPTERS[platform];
  if (!adapter) throw new PlatformError('UPSTREAM_ERROR', 502, 'پلتفرم پشتیبانی نمی‌شود.');

  const { games: rawGames, skippedNonStandard, upstreamRequests } =
    await adapter.fetchRecentStandardGames(username, MAX_GAMES, { fetchImpl: opts.fetchImpl });

  const games = [];
  let skippedBrokenPgn = 0;
  for (const raw of rawGames) {
    const normalized = normalizeGame(raw, username, platform);
    if (normalized === null) skippedBrokenPgn++;
    else games.push(normalized);
  }

  const stats = {
    fetched: rawGames.length,
    skippedNonStandard,
    skippedBrokenPgn,
    returned: games.length,
    upstreamRequests,
  };

  if (games.length === 0) {
    throw new PlatformError('NO_ANALYZABLE_GAMES', 404, 'هیچ بازی استاندارد قابل تحلیلی پیدا نشد.');
  }

  const payload = { games, stats };
  gamesCache.set(cacheKey, payload);
  return { ...payload, fromCache: false };
}
