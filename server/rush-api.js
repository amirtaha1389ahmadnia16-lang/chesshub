/**
 * ChessHub — rush-api.js
 * ------------------------------------------------------------
 * فایل دیتا رکوردهای «پازل عجله‌ای» برای کاربران ثبت‌نام‌شده
 * (data/rush-records.json): { "<username>": { best3min, best5min, bestSurvival, updatedAt } }
 *  • رکورد بهتر جایگزین رکورد قبلی می‌شود؛ عدد بدتر یا برابر تغییر نمی‌کند.
 *  • مهمان رکوردی روی سرور ثبت نمی‌کند (401) — رکوردش فقط روی دستگاه خودش است.
 */
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyToken, tokenFromReq, readJsonBody, isSameOrigin } from './auth.js';
import { atomicWriteJson, withFileLock } from './fs-safe.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(__dirname, 'data', 'rush-records.json');

const MODES = ['3min', '5min', 'survival'];
/* سقف منطقی امتیاز — جلوی رکوردهای جعلی (مثل ۹۹۹۹۹۹) را می‌گیرد؛ سرور نمی‌تواند حل واقعی را راستی‌آزمایی کند */
const MAX_SCORE = { '3min': 120, '5min': 200, survival: 400 };

/** منطق جایگزینی رکورد — فقط عدد بهتر جایگزین می‌شود (برای تست خالص هم خروجی گرفته می‌شود) */
export function mergeRecord(prev, mode, score) {
  const cur = prev && typeof prev === 'object' ? prev : {};
  const old = Number(cur[mode]);
  const next = Number(score);
  if (!Number.isFinite(next) || next < 0) return { changed: false, records: cur };
  if (Number.isFinite(old) && next <= old) return { changed: false, records: cur };
  return { changed: true, records: Object.assign({}, cur, { [mode]: next, updatedAt: Date.now() }) };
}

let cache = null;

async function loadDb() {
  if (cache) return cache;
  try {
    const j = JSON.parse(await readFile(DATA_FILE, 'utf8'));
    cache = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch {
    cache = {};
  }
  return cache;
}

async function saveDb(db) {
  cache = db;
  await withFileLock(DATA_FILE, () => atomicWriteJson(DATA_FILE, db, true));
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

function postGuard(handler) {
  return async (req, res, params, requestId) => {
    if (!isSameOrigin(req)) {
      return json(res, 403, { ok: false, error: { code: 'CSRF', message: 'درخواست از دامنه دیگر مجاز نیست.' } }, req.headers?.origin);
    }
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) {
      return json(res, 415, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'Content-Type باید application/json باشد.' } }, req.headers?.origin);
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return json(res, e.statusCode || 400, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'بدنه درخواست نامعتبر است.' } }, req.headers?.origin);
    }
    return handler(req, res, body, requestId);
  };
}

export function registerRushRoutes(router, corsOrigin) {
  const cors = (req) => req.headers?.origin || corsOrigin;

  router.add('GET', '/api/rush/records', async (req, res) => {
    const user = currentUser(req);
    if (!user) {
      return fail(res, cors(req), 401, 'UNAUTHENTICATED', 'رکورد سروری فقط برای حساب‌های ثبت‌نام‌شده ثبت می‌شود.');
    }
    const db = await loadDb();
    json(res, 200, { ok: true, data: { mode: null, records: db[user.username] || {}, username: user.name } }, cors(req));
  });

  router.add('POST', '/api/rush/records', postGuard(async (req, res, body) => {
    const user = currentUser(req);
    if (!user) {
      return fail(res, cors(req), 401, 'UNAUTHENTICATED', 'برای ثبت رکورد باید وارد حساب خود شو — رکورد مهمان ذخیره نمی‌شود.');
    }
    const mode = MODES.includes(body?.mode) ? body.mode : null;
    if (!mode) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'حالت بازی معتبر نیست.');
    const score = Number(body?.score);
    if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE[mode]) {
      return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'امتیاز نامعتبر است.');
    }
    const db = await loadDb();
    const res2 = mergeRecord(db[user.username], mode, score);
    if (res2.changed) {
      db[user.username] = res2.records;
      await saveDb(db);
    }
    json(res, 200, { ok: true, data: { changed: res2.changed, records: res2.records } }, cors(req));
  }));
}
