/**
 * ChessHub 2.16 — روت‌های «مرور بازی»
 *
 *  POST /api/v1/reviews        → ذخیرهٔ مرور با رمز کوتاه؛ سقف عمر ۲۴ ساعت
 *                                (پارامترهای تحلیل + برچسب‌ها + PGN)
 *  GET  /api/v1/reviews/:code  → بازکردن مرور اشتراکی؛ منقضی → 410 و حذف
 *  GET  /api/v1/pgns           → فهرست PGNهای دائمیِ ذخیره‌شده (تا ۲۰۰ آخر)
 *
 * دیتابیس:
 *  • server/data/reviews.json  — موقت؛ هر رکورد exp دارد و در هر دسترسی پاک‌سازی می‌شود
 *  • server/data/pgns.json     — دائمی؛ PGN + نام بازیکن + نتیجه؛ هرگز پاک نمی‌شود
 */
import { readJsonBody } from './auth.js';
import { sendJson } from './router.js';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteJson, withFileLock } from './fs-safe.js';
import { stripTags } from './sanitize.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, 'data');
const REVIEWS_FILE = join(DATA_DIR, 'reviews.json');
const PGNS_FILE = join(DATA_DIR, 'pgns.json');

const REVIEWS_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_REVIEWS = 500;      // سقف رکوردهای زندهٔ مرور
const MAX_PGNS = 2000;        // سقف دیتابیس دائمی PGN
const MAX_BODY = 2 * 1024 * 1024; // تا ۲ مگابایت — PGN و برچسب‌های تحلیل

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // بدون ابهام O/0/I/1
function makeCode() {
  const bytes = randomBytes(6);
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return 'GR-' + s;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  return atomicWriteJson(file, value);
}

function purgeExpired(reviews) {
  const now = Date.now();
  const alive = {};
  for (const [code, rec] of Object.entries(reviews)) {
    if (rec && typeof rec.exp === 'number' && rec.exp > now) alive[code] = rec;
  }
  return alive;
}

function slim(body) {
  // فقط فیلدهای لازم — اندازهٔ رکورد کنترل شود
  const pgn = String(body.pgn || '').slice(0, 64 * 1024);
  const judged = Array.isArray(body.judged) ? body.judged.slice(0, 400) : [];
  const reps = Array.isArray(body.reps) ? body.reps.slice(0, 400) : [];
  const fens = Array.isArray(body.fens) ? body.fens.slice(0, 400) : [];
  return {
    pgn,
    name: stripTags(body.name || '', 60),
    result: String(body.result || '*').slice(0, 10),
    date: stripTags(body.date || '', 40),
    cfg: body.cfg && typeof body.cfg === 'object' ? body.cfg : null,
    judged,
    reps,
    fens,
    summary: body.summary && typeof body.summary === 'object' ? body.summary : null,
  };
}

export function registerReviewRoutes(router, corsOrigin) {
  // ذخیرهٔ مرور اشتراکی + ثبت دائمی PGN در دیتابیس
  router.add('POST', '/api/v1/reviews', async (req, res, _params, requestId) => {
    if (!isSameOriginSimple(req)) {
      return sendJson(res, 403, { ok: false, error: { code: 'CSRF', message: 'درخواست از دامنه دیگر مجاز نیست.' } }, requestId, corsOrigin);
    }
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) {
      return sendJson(res, 415, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'Content-Type باید application/json باشد.' } }, requestId, corsOrigin);
    }
    let body;
    try {
      body = await readJsonBody(req, MAX_BODY);
    } catch {
      return sendJson(res, 400, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'بدنهٔ درخواست نامعتبر یا بزرگ‌تر از حد مجاز است.' } }, requestId, corsOrigin);
    }
    if (!body || !String(body.pgn || '').trim()) {
      return sendJson(res, 400, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'PGN بازی لازم است.' } }, requestId, corsOrigin);
    }

    const payload = slim(body);
    const code = makeCode();

    // مرور موقت — ۲۴ ساعت
    try {
      await withFileLock(REVIEWS_FILE, async () => {
        const reviews = purgeExpired(await readJson(REVIEWS_FILE, {}));
        reviews[code] = { exp: Date.now() + REVIEWS_TTL_MS, savedAt: Date.now(), payload };
        const keys = Object.keys(reviews);
        if (keys.length > MAX_REVIEWS) {
          keys.sort((a, b) => (reviews[a].savedAt || 0) - (reviews[b].savedAt || 0));
          for (const k of keys.slice(0, keys.length - MAX_REVIEWS)) delete reviews[k];
        }
        await writeJson(REVIEWS_FILE, reviews);
      });
    } catch {
      return sendJson(res, 500, { ok: false, error: { code: 'STORAGE', message: 'ذخیرهٔ مرور ممکن نشد.' } }, requestId, corsOrigin);
    }

    // دیتابیس دائمی PGN — با نام بازیکن؛ هرگز پاک نمی‌شود
    try {
      await withFileLock(PGNS_FILE, async () => {
        const pgns = await readJson(PGNS_FILE, []);
        pgns.push({
          name: payload.name || 'مهمان',
          result: payload.result || '*',
          date: payload.date || '',
          pgn: payload.pgn,
          savedAt: Date.now(),
        });
        while (pgns.length > MAX_PGNS) pgns.shift();
        await writeJson(PGNS_FILE, pgns);
      });
    } catch { /* ذخیرهٔ دائمی خراب شد ولی مرور ۲۴ساعته سالم است */ }

    return sendJson(res, 201, { ok: true, data: { code, expiresInHours: 24 }, meta: { requestId } }, requestId, corsOrigin);
  });

  // بازکردن مرور اشتراکی با رمز — منقضی → 410 و حذف
  router.add('GET', '/api/v1/reviews/:code', async (req, res, params, requestId) => {
    const code = String((params && params.code) || '').toUpperCase().trim();
    if (!/^GR-[A-Z2-9]{6}$/.test(code)) {
      return sendJson(res, 400, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'رمز مرور نامعتبر است.' } }, requestId, corsOrigin);
    }
    let reviews;
    try {
      reviews = await withFileLock(REVIEWS_FILE, async () => {
        const all = await readJson(REVIEWS_FILE, {});
        const alive = purgeExpired(all);
        // فقط وقتی چیزی منقضی شده بازنویسی کن (قبلاً هر GET کل فایل را می‌نوشت)
        if (Object.keys(alive).length !== Object.keys(all).length) await writeJson(REVIEWS_FILE, alive);
        return alive;
      });
    } catch {
      reviews = {};
    }
    const rec = reviews[code];
    if (!rec) {
      return sendJson(res, 410, { ok: false, error: { code: 'EXPIRED', message: 'این مرور منقضی شده است — لینک تا ۲۴ ساعت معتبر بود.' } }, requestId, corsOrigin);
    }
    return sendJson(res, 200, { ok: true, data: { payload: rec.payload, exp: rec.exp }, meta: { requestId } }, requestId, corsOrigin);
  });

  // فهرست PGNهای دائمی (برای نمایش‌های آینده)
  router.add('GET', '/api/v1/pgns', async (req, res, _params, requestId) => {
    try {
      const pgns = await readJson(PGNS_FILE, []);
      const list = pgns.slice(-200).reverse().map((p) => ({
        name: p.name, result: p.result, date: p.date, savedAt: p.savedAt,
      }));
      return sendJson(res, 200, { ok: true, data: { count: pgns.length, list }, meta: { requestId } }, requestId, corsOrigin);
    } catch {
      return sendJson(res, 200, { ok: true, data: { count: 0, list: [] }, meta: { requestId } }, requestId, corsOrigin);
    }
  });
}

// same-origin ساده — مثل auth-api اما مستقل تا وابستگی چرخدگی پیدا نکند
function isSameOriginSimple(req) {
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // بدون Origin (مثلاً tab same-origin) → مجاز
  try {
    const host = req.headers.host;
    return new URL(String(origin)).host === String(host);
  } catch {
    return false;
  }
}
