/**
 * ChessHub — admin-api.js | پنل مدیریت «Team ChessHub»
 * ------------------------------------------------------------
 * دسترسی فقط با حساب «Team ChessHub» (نام/رمز در server/data/accounts.json
 * توسط مهاجرت ساخته می‌شود). مسیرها:
 *   GET  /api/v1/admin/users      → فهرست همهٔ حساب‌ها (بدون هش)
 *   POST /api/v1/admin/users/op   → ban | unban | delete | set-password
 *   GET  /api/v1/admin/content    → کل محتوای انجمنی (حتی خصوصی)
 *   POST /api/v1/admin/content/op → publish (نویسنده: Team ChessHub) | update | delete
 * حذف حساب = بیرون‌اندازی فوری (توکن‌هایش با verifyToken رد می‌شوند چون حساب نیست)
 */
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyToken, tokenFromReq, readJsonBody, isSameOrigin, normName, storePassword, validatePassword, revealPassword } from './auth.js';
import { sanitizeHtml } from './sanitize.js';
import { withFileLock, atomicWriteJson } from './fs-safe.js';
import { readAccounts, writeAccounts } from './auth.js';
import { syncStatus, pushChanged } from './github-sync.js'; /* 🔧 v5.6 */
import { loadCommunityDb, saveCommunityDb, publicItem } from './community-api.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TYPES = ['lessons', 'openings', 'articles', 'endgames'];

const loadCommunity = loadCommunityDb;
const saveCommunity = saveCommunityDb;

/* 🔧 v5.5 — گارد ادمین نقش‌محور: هر حسابی که isAdmin=true دارد.
   چک از روی دیتابیس (نه توکن) → تغییر نقش فوری اعمال می‌شود. */
function adminPayload(req) {
  const p = verifyToken(tokenFromReq(req));
  if (!p || !p.u) return null;
  const rec = readAccounts()[p.u];
  return rec && rec.isAdmin ? p : null;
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

/* محافظ CSRF + JSON + نشست ادمین */
function guard(handler) {
  return async (req, res, params, requestId) => {
    if (!isSameOrigin(req)) return fail(res, req.headers?.origin, 403, 'CSRF', 'درخواست از دامنه دیگر مجاز نیست.');
    const p = adminPayload(req);
    if (!p) return fail(res, req.headers?.origin, 403, 'FORBIDDEN', 'دسترسی مدیریت لازم است — با یک حساب ادمین وارد شو.');
    let body = {};
    try {
      body = await readJsonBody(req, 262144);
    } catch {
      body = {};
    }
    return handler(req, res, body, p);
  };
}

function newId() {
  return 'srv_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

/* محافظ CSRF + JSON + نشست ادمین */

export function registerAdminRoutes(router, corsOrigin) {
  const cors = (req) => req.headers?.origin || corsOrigin;

  /* فهرست کاربران */
  router.add('GET', '/api/v1/admin/users', async (req, res) => {
    const p = adminPayload(req);
    if (!p) return fail(res, cors(req), 403, 'FORBIDDEN', 'دسترسی مدیریت لازم است.');
    const map = readAccounts();
    const users = Object.entries(map)
      .map(([key, r]) => ({
        username: key,
        name: r.name,
        email: r.email || '',
        avatar: r.avatar || '',
        createdAt: r.createdAt || 0,
        lastLoginAt: r.lastLoginAt || 0,
        banned: !!r.banned,
        isAdmin: !!r.isAdmin,
        /* v5.4 — ستون پسورد جدول «همهٔ کاربران»: متنِ واقعی پسورد هر
           کاربر (نسخهٔ AES-256-GCM ذخیره‌شده هنگام ثبت‌نام/تغییر رمز
           decode می‌شود). اگر حساب قدیمی pwdEnc نداشت «—» می‌بیند تا با
           اولین تغییر رمز پر شود. */
        hasPassword: !!r.hash,
        password: revealPassword(r),
        passwordChangedAt: r.passwordChangedAt || 0,
      }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    json(res, 200, { ok: true, data: { users, total: users.length } }, cors(req));
  });

  /* عملیات روی کاربر: ban | unban | delete | set-password */
  router.add('POST', '/api/v1/admin/users/op', guard(async (req, res, body, p) => {
    const op = String(body.op || '');
    const key = normName(body.name || '');
    const map = readAccounts();
    const rec = map[key];
    if (!rec) return fail(res, cors(req), 404, 'NOT_FOUND', 'این حساب وجود ندارد.');
    /* ادمین‌ها از حذف/مسدودی مصون‌اند (set-admin و set-password آزاد است) */
    if (rec.isAdmin && op !== 'set-password' && op !== 'set-admin') {
      return fail(res, cors(req), 403, 'FORBIDDEN', 'حساب‌های مدیریت قابل حذف/مسدودسازی نیستند.');
    }
    if (op === 'ban' || op === 'unban') {
      rec.banned = op === 'ban';
      writeAccounts(map);
      return json(res, 200, { ok: true, username: key, banned: rec.banned }, cors(req));
    }
    if (op === 'delete') {
      delete map[key];
      writeAccounts(map);
      /* حساب پاک شد → همهٔ توکن‌هایش فوراً بی‌اعتبار می‌شوند (کیک کامل) */
      return json(res, 200, { ok: true, deleted: key }, cors(req));
    }
    /* 🔧 v5.5 — ارتقا/سلب ادمین از پنل. ادمین نمی‌تواند خودش را از مدیریت درآورد
       (تا آخرین ادمین حذف نشود و قفل نشود). */
    if (op === 'set-admin') {
      if (key === p.u) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'نمی‌توانی نقش خودت را عوض کنی.');
      rec.isAdmin = !!body.admin;
      writeAccounts(map);
      return json(res, 200, { ok: true, username: key, isAdmin: rec.isAdmin }, cors(req));
    }
    if (op === 'set-password') {
      const pw = String(body.password || '');
      const perr = validatePassword(pw, rec.name);
      if (perr) return fail(res, cors(req), 400, 'VALIDATION_ERROR', perr);
      storePassword(rec, pw);
      rec.passwordChangedAt = Date.now();
      writeAccounts(map);
      return json(res, 200, { ok: true, username: key, passwordReset: true }, cors(req));
    }
    return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'عملیات معتبر نیست.');
  }));

  /* 🔧 v5.6 — وضعیت و اجرای دستی سینک گیت‌هاب */
  router.add('GET', '/api/v1/admin/sync/status', (req, res) => {
    if (!adminPayload(req)) return fail(res, cors(req), 403, 'FORBIDDEN', 'دسترسی مدیریت لازم است.');
    json(res, 200, { ok: true, sync: syncStatus() }, cors(req));
  });
  router.add('POST', '/api/v1/admin/sync/now', guard(async (req, res) => {
    await pushChanged('manual — از پنل ادمین');
    json(res, 200, { ok: true, sync: syncStatus() }, cors(req));
  }));

  /* کل محتوای انجمنی — حتی خصوصی */
  router.add('GET', '/api/v1/admin/content', async (req, res) => {
    const p = adminPayload(req);
    if (!p) return fail(res, cors(req), 403, 'FORBIDDEN', 'دسترسی مدیریت لازم است.');
    const db = await loadCommunity();
    json(res, 200, {
      ok: true,
      data: {
        lessons: db.lessons.map(publicItem),
        openings: db.openings.map(publicItem),
        articles: db.articles.map(publicItem),
        endgames: db.endgames.map(publicItem),
      },
    }, cors(req));
  });

  /* انتشار/ویرایش/حذف محتوا با دسترسی مدیریت */
  router.add('POST', '/api/v1/admin/content/op', guard(async (req, res, body, admin) => {
    const op = String(body.op || '');
    const type = TYPES.includes(body?.type) ? body.type : null;
    if (!type) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'نوع محتوا معتبر نیست.');
    const db = await loadCommunity();
    const list = db[type];
    const now = Date.now();

    if (op === 'publish') {
      const item = body?.item;
      if (!item || typeof item !== 'object') return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'دادهٔ محتوا ناقص است.');
      let rec;
      if (type === 'openings') {
        if (!String(item.name || '').trim() || !Array.isArray(item.moves) || !item.moves.length) {
          return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'نام و حرکات گشایش لازم است.');
        }
        rec = {
          id: newId(), authorUsername: admin.u, authorName: admin.n, visibility: item.visibility === 'private' ? 'private' : 'public',
          createdAt: now, updatedAt: now,
          name: String(item.name).slice(0, 200),
          moves: item.moves.slice(0, 80).map((m) => String(m).slice(0, 20)),
          categoryCode: String(item.categoryCode || 'other').slice(0, 12),
          categoryName: String(item.categoryName || '').slice(0, 80),
          variants: Array.isArray(item.variants) ? item.variants.slice(0, 40) : [],
          thumbIcon: String(item.thumbIcon || 'fas fa-chess-knight').slice(0, 80),
          color: /^#[0-9a-fA-F]{3,8}$/.test(String(item.color || '')) ? item.color : '#2c7da0',
        };
      } else {
        if (!String(item.title || '').trim()) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'عنوان لازم است.');
        rec = {
          id: newId(), authorUsername: admin.u, authorName: admin.n, visibility: item.visibility === 'private' ? 'private' : 'public',
          createdAt: now, updatedAt: now,
          title: String(item.title).slice(0, 200),
          category: String(item.category || '').slice(0, 60),
          level: String(item.level || '').slice(0, 40),
          duration: String(item.duration || '').slice(0, 40),
          description: String(item.description || '').slice(0, 500),
          thumbIcon: String(item.thumbIcon || 'fas fa-book').slice(0, 80),
          color: /^#[0-9a-fA-F]{3,8}$/.test(String(item.color || '')) ? item.color : '#2c7da0',
          content: sanitizeHtml(item.content || ''),
        };
      }
      list.unshift(rec);
      await saveCommunity(db);
      return json(res, 201, { ok: true, item: publicItem(rec) }, cors(req));
    }

    const id = String(body?.id || '');
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) return fail(res, cors(req), 404, 'NOT_FOUND', 'این محتوا روی سرور نیست.');

    if (op === 'delete') {
      list.splice(idx, 1);
      await saveCommunity(db);
      return json(res, 200, { ok: true, deleted: id }, cors(req));
    }

    if (op === 'update') {
      const patch = body?.item || {};
      if ('visibility' in patch && (patch.visibility === 'public' || patch.visibility === 'private')) {
        list[idx].visibility = patch.visibility;
      }
      const strFields = type === 'openings'
        ? ['name', 'categoryCode', 'categoryName', 'thumbIcon', 'color']
        : type === 'endgames'
          ? ['title', 'level', 'description', 'thumbIcon', 'color']
          : ['title', 'category', 'level', 'duration', 'description', 'thumbIcon', 'color', 'content'];
      for (const f of strFields) {
        if (f in patch && patch[f] != null) {
          list[idx][f] = f === 'content' ? sanitizeHtml(patch[f]) : String(patch[f]).slice(0, f === 'content' ? 100000 : 200);
        }
      }
      if (type === 'openings' && Array.isArray(patch.moves)) {
        list[idx].moves = patch.moves.slice(0, 80).map((m) => String(m).slice(0, 20));
      }
      /* تغییر نام نویسنده نمایشی — مالکیت فنی (authorUsername) دست‌نخورده می‌ماند */
      if ('authorName' in patch && patch.authorName != null) {
        list[idx].authorName = String(patch.authorName).slice(0, 60);
      }
      list[idx].updatedAt = now;
      await saveCommunity(db);
      return json(res, 200, { ok: true, item: publicItem(list[idx]) }, cors(req));
    }

    return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'عملیات معتبر نیست.');
  }));
}
