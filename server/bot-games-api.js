/**
 * ChessHub — bot-games-api.js  (🔧 v6.6)
 * ------------------------------------------------------------
 * بخش «تاریخچه» — ذخیرهٔ همهٔ بازی‌های کاربران با بات‌ها روی سرور
 * فایل دیتا (data/bot-games.json): { games: [ ...جدیدترین اول ], updatedAt }
 *  • هر رکورد: { id, owner ('u:نام' یا 'g:شناسه‌دستگاه'), ownerName, guest,
 *    botId, botName, userColor, result, reason, moves, pgn, timeControl,
 *    durationMs, endedAt }
 *  • سقف نگهداری: MAX_GAMES رکورد آخر — فایل هرگز بی‌رویه بزرگ نمی‌شود.
 *  • مهمان هم می‌تواند ذخیره کند (شناسهٔ تصادفی دستگاهش)؛ خواندن فقط با همان
 *    شناسه ممکن است — بدون ورود هیچ‌کس به تاریخچهٔ دیگران دسترسی ندارد.
 */
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyToken, tokenFromReq, readJsonBody, isSameOrigin } from './auth.js';
import { atomicWriteJson, withFileLock } from './fs-safe.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(__dirname, 'data', 'bot-games.json');

const MAX_GAMES = 5000;          // سقف رکوردهای فایل
const MAX_PGN_BYTES = 12 * 1024; // سقف PGN هر بازی
const REASONS = ['checkmate', 'stalemate', 'insufficient', 'threefold', 'fifty', 'timeout', 'resign', 'abandon'];
const RESULTS = ['1-0', '0-1', '1/2-1/2'];

let cache = null;

async function loadDb() {
  if (cache) return cache;
  try {
    const j = JSON.parse(await readFile(DATA_FILE, 'utf8'));
    cache = j && Array.isArray(j.games) ? j : { games: [], updatedAt: Date.now() };
  } catch {
    cache = { games: [], updatedAt: Date.now() };
  }
  return cache;
}

async function saveDb(db) {
  db.updatedAt = Date.now();
  if (db.games.length > MAX_GAMES) db.games = db.games.slice(0, MAX_GAMES);
  await atomicWriteJson(DATA_FILE, db, false);
}

function currentUser(req) {
  const payload = verifyToken(tokenFromReq(req));
  return payload ? { username: payload.u, name: payload.n } : null;
}

function json(res, status, payload, corsOrigin) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'access-control-allow-origin': corsOrigin,
  });
  res.end(body);
}

function fail(res, corsOrigin, status, code, message) {
  json(res, status, { ok: false, error: { code, message } }, corsOrigin);
}

/* اعتبارسنجی و نرمال‌سازی رکورد ورودی — خروجی null یعنی رد */
export function sanitizeBotGame(body, sessionUser) {
  const b = body && typeof body === 'object' ? body : {};
  const botId = String(b.botId || '').slice(0, 40);
  const botName = String(b.botName || '').slice(0, 40);
  if (!botId || !botName) return null;

  const result = RESULTS.includes(b.result) ? b.result : null;
  const reason = REASONS.includes(b.reason) ? b.reason : null;
  if (!result || !reason) return null;

  const moves = Number(b.moves);
  if (!Number.isInteger(moves) || moves < 2 || moves > 1000) return null;

  const userColor = b.userColor === 'b' ? 'b' : 'w';
  const timeControl = String(b.timeControl || '-').slice(0, 12);
  const durationMs = Number.isFinite(Number(b.durationMs))
    ? Math.max(0, Math.min(24 * 3600 * 1000, Math.round(Number(b.durationMs)))) : 0;

  let pgn = String(b.pgn || '');
  if (pgn.length > MAX_PGN_BYTES) pgn = pgn.slice(0, MAX_PGN_BYTES);
  if (!/\[Event /.test(pgn)) pgn = ''; // PGN بدون سرستون را ذخیره نکن

  /* 🔧 v6.7 — حرکات UCI برای دکمهٔ «مرور بازی» در تاریخچه */
  let uci = [];
  if (Array.isArray(b.uci)) {
    uci = b.uci
      .filter(function (x) { return /^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(String(x)); })
      .slice(0, 300);
  }

  let owner, ownerName, guest = false;
  if (sessionUser) {
    owner = 'u:' + sessionUser.username;
    ownerName = sessionUser.name;
  } else {
    const gid = String(b.guestId || '');
    if (!/^g[0-9a-f-]{8,40}$/i.test(gid)) return null; // شناسهٔ مهمان باید از الگو پیروی کند
    owner = 'g:' + gid;
    ownerName = 'مهمان';
    guest = true;
  }

  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    owner,
    ownerName: String(ownerName).slice(0, 40),
    guest,
    botId,
    botName,
    userColor,
    result,
    reason,
    moves,
    pgn,
    uci,
    timeControl,
    durationMs,
    endedAt: Number.isFinite(Number(b.endedAt)) ? Math.round(Number(b.endedAt)) : Date.now(),
  };
}

/** فیلتر تاریخچه بر اساس مالک — برای تست و صفحهٔ تاریخچه */
export function filterGames(games, owner, limit) {
  const out = games.filter((g) => g.owner === owner);
  return out.slice(0, Math.max(1, Math.min(200, limit | 0 || 50)));
}

export function registerBotGamesRoutes(router, corsOrigin) {
  const cors = (req) => req.headers?.origin || corsOrigin;
  const postGuard = (handler) => async (req, res, params, requestId) => {
    if (!isSameOrigin(req)) {
      return fail(res, cors(req), 403, 'CSRF', 'درخواست از دامنه دیگر مجاز نیست.');
    }
    let body;
    try {
      body = await readJsonBody(req, 64 * 1024);
    } catch (e) {
      return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'بدنهٔ درخواست نامعتبر است.');
    }
    return handler(req, res, body, requestId);
  };

  router.add('POST', '/api/bot-games', postGuard(async (req, res, body) => {
    const user = currentUser(req);
    const rec = sanitizeBotGame(body, user);
    if (!rec) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'رکورد بازی نامعتبر است — ذخیره نشد.');
    await withFileLock(DATA_FILE, async () => {
      const db = await loadDb();
      db.games.unshift(rec);
      await saveDb(db);
    });
    json(res, 200, { ok: true, data: { id: rec.id } }, cors(req));
  }));

  router.add('GET', '/api/bot-games', async (req, res) => {
    const user = currentUser(req);
    const url = new URL(req.url, 'http://local');
    const limit = Number(url.searchParams.get('limit') || 30);
    let owner = null;
    if (user) owner = 'u:' + user.username;
    const guestId = String(url.searchParams.get('guest') || '');
    if (!owner && guestId) {
      if (!/^g[0-9a-f-]{8,40}$/i.test(guestId)) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'شناسهٔ مهمان نامعتبر است.');
      owner = 'g:' + guestId;
    }
    if (!owner) return fail(res, cors(req), 401, 'UNAUTHENTICATED', 'برای دیدن تاریخچه وارد شو یا شناسهٔ دستگاه را بفرست.');
    const db = await loadDb();
    const games = filterGames(db.games, owner, limit);
    json(res, 200, { ok: true, data: { games, total: games.length } }, cors(req));
  });
}
