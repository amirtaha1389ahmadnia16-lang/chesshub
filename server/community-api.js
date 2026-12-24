/**
 * ChessHub — community-api.js
 * ------------------------------------------------------------
 * ذخیرهٔ واقعی محتوای انجمنی روی سرور (فایل data/community.json):
 *  • درس‌های کاربران با دید عمومی/خصوصی — خصوصی فقط برای سازندهٔ خودش
 *    برمی‌گردد ولی همیشه در فایل ذخیره می‌ماند تا با عمومی‌کردن نمایش داده شود.
 *  • انتشار/ویرایش/حذف فقط با نشست معتبر؛ مهمان اجازهٔ ساختن درس ندارد.
 *  • فقط سازندهٔ درس می‌تواند آن را ویرایش یا حذف کند.
 *  • «از شما» (تعداد درس‌های هر کاربر) از همین فایل در مسیر جداگانه خوانده می‌شود.
 */
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyToken, tokenFromReq, readJsonBody, isSameOrigin, normName, readAccounts } from './auth.js';
import { sanitizeHtml } from './sanitize.js';
import { atomicWriteJson, withFileLock } from './fs-safe.js';
import { scheduleSync } from './github-sync.js'; /* 🔧 v5.6 — push داده به گیت‌هاب */

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(__dirname, 'data', 'community.json');

const TYPES = ['lessons', 'openings', 'articles', 'endgames'];
const VISIBILITIES = ['public', 'private'];

let cache = null;

async function loadDb() {
  if (cache) return cache;
  try {
    const j = JSON.parse(await readFile(DATA_FILE, 'utf8'));
    cache = {
      lessons: Array.isArray(j.lessons) ? j.lessons : [],
      openings: Array.isArray(j.openings) ? j.openings : [],
      articles: Array.isArray(j.articles) ? j.articles : [],
      endgames: Array.isArray(j.endgames) ? j.endgames : [],
    };
  } catch {
    cache = { lessons: [], openings: [], articles: [], endgames: [] };
  }
  return cache;
}

async function saveDb(db) {
  cache = db;
  // نوشتن اتمیک + صف سریال → بدون خرابی فایل و بدون race
  await withFileLock(DATA_FILE, () => atomicWriteJson(DATA_FILE, db, true));
  try { scheduleSync('community'); } catch {} /* 🔧 v5.6 */
}

/** شناسهٔ غیرقابل‌حدس (قبلاً Math.random بود) */
function newId() {
  return 'srv_' + Date.now().toString(36) + randomBytes(5).toString('hex');
}

/** نشست فعلی یا null — توکن از کوکی HttpOnly خوانده می‌شود */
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

/** خطای استاندارد API */
function fail(res, corsOrigin, status, code, message) {
  json(res, status, { ok: false, error: { code, message } }, corsOrigin);
}

/** رکورد درس را به شکل امن برای کلاینت برمی‌گرداند
    🔧 v6.3 — پرچم «owned»: فقط وقتی کاربرِ درخواست‌دهنده همان سازندهٔ رکورد است
    true می‌شود؛ کلاینت دکمهٔ ویرایش/حذف را بر همین اساس نشان می‌دهد (به‌جای
    تطبیق نامِ محلی که با تعویض مرورگر/صفحه از بین می‌رفت). */
function publicItem(rec, user) {
  const owned = !!(user && rec.authorUsername && rec.authorUsername === user.username);
  /* آخربازی‌های کاربران — پوزیسیون + مراحل ضبط‌شده */
  if (rec.fen) {
    return {
      id: rec.id,
      title: rec.title,
      level: rec.level,
      description: rec.description,
      fen: rec.fen,
      steps: Array.isArray(rec.steps) ? rec.steps : [],
      author: rec.authorName,
      authorUsername: rec.authorUsername,
      visibility: rec.visibility,
      owned,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
  }
  /* گشایش‌ها ساختار خودشان را دارند (name/moves/variants) */
  if (rec.name && !rec.title) {
    return {
      id: rec.id,
      name: rec.name,
      moves: rec.moves,
      categoryCode: rec.categoryCode,
      categoryName: rec.categoryName,
      variants: rec.variants || [],
      thumbIcon: rec.thumbIcon,
      color: rec.color,
      author: rec.authorName,
      visibility: rec.visibility,
      owned,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
  }
  return {
    id: rec.id,
    title: rec.title,
    category: rec.category,
    level: rec.level,
    duration: rec.duration,
    description: rec.description,
    thumbIcon: rec.thumbIcon,
    color: rec.color,
    content: sanitizeHtml(rec.content), // پاک‌سازی هنگام خواندن → داده‌های قدیمی/آلوده هم امن می‌شوند
    author: rec.authorName,
    visibility: rec.visibility,
    owned,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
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
      body = await readJsonBody(req, 786432);
    } catch (e) {
      return json(res, e.statusCode || 400, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'بدنه درخواست نامعتبر است.' } }, req.headers?.origin);
    }
    return handler(req, res, body, requestId);
  };
}

export function registerCommunityRoutes(router, corsOrigin) {
  const cors = (req) => req.headers?.origin || corsOrigin;

  /* محتوای انجمنی — عمومی برای همه؛ خصوصی فقط برای سازندهٔ واردشده */
  router.add('GET', '/api/community/content', async (req, res) => {
    const db = await loadDb();
    const user = currentUser(req);
    const visible = db.lessons.filter(
      (l) => l.visibility !== 'private' || (user && l.authorUsername === user.username)
    );
    const lessons = visible.map((l) => publicItem(l, user));
    /* گشایش‌های خصوصی هم فقط برای سازندهٔ خودش */
    const visibleOpenings = db.openings.filter(
      (o) => o.visibility !== 'private' || (user && o.authorUsername === user.username)
    );
    const openings = visibleOpenings.map((o) => publicItem(o, user));
    /* آخربازی‌های خصوصی هم فقط برای سازندهٔ خودش */
    const visibleEndgames = db.endgames.filter(
      (e) => e.visibility !== 'private' || (user && e.authorUsername === user.username)
    );
    const endgames = visibleEndgames.map((e) => publicItem(e, user));
    /* مقالات هم مثل درس‌ها: خصوصی فقط برای سازنده (قبلاً همه را بدون فیلتر برمی‌گرداند) */
    const articles = db.articles
      .filter((a) => a.visibility !== 'private' || (user && a.authorUsername === user.username))
      .map((a) => publicItem(a, user));
    const payload = {
      ok: true,
      lessons,
      openings,
      endgames,
      articles,
      data: { lessons, openings, endgames, articles },
    };
    json(res, 200, payload, cors(req));
  });

  /* «از شما» — تعداد درس‌های ساختهٔ کاربر واردشده (داده در فایل جدا نگه‌داری می‌شود) */
  /* لایهٔ «اورراید» پیش‌فرض‌های سایت (ویرایش/حذف محتوای پیش‌فرض) — فقط خواندن؛ فایل اختیاری server/data/overrides.json
     شکل: { "lessons": { "<id>": { "deleted": true } | { "patch": {...} } } }. نبود فایل = بدون اورراید. */
  router.add('GET', '/api/admin/overrides', async (req, res) => {
    let overrides = {};
    try {
      const j = JSON.parse(await readFile(join(dirname(DATA_FILE), 'overrides.json'), 'utf8'));
      if (j && typeof j === 'object' && j.overrides && typeof j.overrides === 'object') overrides = j.overrides;
      else if (j && typeof j === 'object') overrides = j;
    } catch { /* اختیاری */ }
    json(res, 200, { ok: true, overrides }, cors(req));
  });

  router.add('GET', '/api/community/mine', async (req, res) => {
    const user = currentUser(req);
    if (!user) return fail(res, cors(req), 401, 'UNAUTHENTICATED', 'برای دیدن آمار خودت وارد شو.');
    const db = await loadDb();
    /* ?type=openings یا articles — شمارش فقط همان نوع (پیش‌فرض: دروس) */
    const q = String(req.url || '').split('?')[1] || '';
    const qtype = new URLSearchParams(q).get('type');
    const src =
      qtype === 'openings'
        ? db.openings
        : qtype === 'articles'
          ? db.articles
          : qtype === 'endgames'
            ? db.endgames
            : db.lessons;
    const mineList = src.filter((l) => l.authorUsername === user.username);
    json(res, 200, {
      ok: true,
      data: {
        count: mineList.length,
        username: user.name,
        /* شناسهٔ درس‌های خودِ کاربر — کلاینت فقط برای همین‌ها آیکن ویرایش می‌گذارد */
        /* v5.3 — عنوان هر نوع: درس/مقاله «title»، گشایش/پایان‌بازی «name» */
        items: mineList.map((l) => ({
          id: l.id,
          title: l.title || l.name || '',
          visibility: l.visibility,
          createdAt: l.createdAt || 0,
        })),
      },
    }, cors(req));
  });

  /* انتشار/ویرایش/حذف — فقط کاربر واردشده؛ فقط سازنده ویرایش/حذف می‌کند */
  router.add('POST', '/api/community/publish', postGuard(async (req, res, body) => {
    const user = currentUser(req);
    if (!user) {
      return fail(res, cors(req), 401, 'UNAUTHENTICATED', 'برای ساختن درس اول وارد حساب خود شو — مهمان اجازهٔ انتشار ندارد.');
    }
    const type = TYPES.includes(body?.type) ? body.type : null;
    if (!type) return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'نوع محتوا معتبر نیست.');
    const action = body?.action;
    if (!['publish', 'update', 'delete'].includes(action)) {
      return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'عملیات معتبر نیست.');
    }
    const db = await loadDb();
    const list = db[type];

    if (action === 'publish' && type === 'openings') {
      const item = body?.item;
      if (
        !item ||
        typeof item !== 'object' ||
        !String(item.name || '').trim() ||
        !Array.isArray(item.moves) ||
        !item.moves.length
      ) {
        return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'دادهٔ گشایش ناقص است.');
      }
      const visibility = VISIBILITIES.includes(item.visibility) ? item.visibility : 'public';
      const now = Date.now();
      const rec = {
        id: newId(),
        authorUsername: user.username,
        authorName: user.name,
        visibility,
        createdAt: now,
        updatedAt: now,
        name: String(item.name).slice(0, 200),
        moves: item.moves.slice(0, 80).map((m) => String(m).slice(0, 20)),
        categoryCode: String(item.categoryCode || 'other').slice(0, 12),
        categoryName: String(item.categoryName || '').slice(0, 80),
        variants: Array.isArray(item.variants) ? item.variants.slice(0, 40) : [],
        thumbIcon: String(item.thumbIcon || 'fas fa-chess-knight').slice(0, 80),
        color: /^#[0-9a-fA-F]{3,8}$/.test(String(item.color || '')) ? item.color : '#2c7da0',
      };
      list.unshift(rec);
      await saveDb(db);
      return json(res, 201, { ok: true, item: publicItem(rec, user) }, cors(req));
    }

    if (action === 'publish' && type === 'endgames') {
      const item = body?.item;
      const fenOk =
        item &&
        typeof item.fen === 'string' &&
        /^[pnbrqkPNBRQK1-8/]{8,80} [wb] [KQkq-]{1,4} (-|[a-h][36]|) \d+ \d+$/.test(item.fen);
      if (
        !item ||
        typeof item !== 'object' ||
        !String(item.title || '').trim() ||
        !fenOk
      ) {
        return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'دادهٔ آخربازی ناقص یا پوزیسیون غیرقانونی است.');
      }
      const stepsIn = Array.isArray(item.steps) ? item.steps.slice(0, 40) : [];
      const visibility = VISIBILITIES.includes(item.visibility) ? item.visibility : 'public';
      const now = Date.now();
      const rec = {
        id: newId(),
        authorUsername: user.username,
        authorName: user.name,
        visibility,
        createdAt: now,
        updatedAt: now,
        title: String(item.title).slice(0, 200),
        level: String(item.level || 'عمومی').slice(0, 40),
        description: String(item.description || '').slice(0, 500),
        fen: String(item.fen).slice(0, 90),
        steps: stepsIn.map((s) => ({
          moves: Array.isArray(s?.moves) ? s.moves.slice(0, 2).map((m) => String(m).slice(0, 10)) : [],
          text: String(s?.text || '').slice(0, 500),
          arrows: Array.isArray(s?.arrows) ? s.arrows.slice(0, 6).filter((a) => /^[a-h][1-8][a-h][1-8]$/.test(String(a))) : [],
          marks: Array.isArray(s?.marks) ? s.marks.slice(0, 6).filter((m) => /^[a-h][1-8]$/.test(String(m))) : [],
        })),
      };
      list.unshift(rec);
      await saveDb(db);
      return json(res, 201, { ok: true, item: publicItem(rec, user) }, cors(req));
    }

    if (action === 'publish') {
      const rawItem = body?.item;
      if (!rawItem || typeof rawItem !== 'object' || !String(rawItem.title || '').trim()) {
        return fail(res, cors(req), 400, 'VALIDATION_ERROR', 'دادهٔ درس ناقص است.');
      }
      /* نام‌های مستعار دفترچهٔ مقاله — icon/desc/body → thumbIcon/description/content */
      const item = Object.assign({}, rawItem, {
        thumbIcon: rawItem.thumbIcon || rawItem.icon,
        description: rawItem.description || rawItem.desc,
        content: rawItem.content || rawItem.body,
      });
      const visibility = VISIBILITIES.includes(item.visibility) ? item.visibility : 'public';
      const now = Date.now();
      const rec = {
        id: newId(),
        authorUsername: user.username,
        authorName: user.name,
        visibility,
        createdAt: now,
        updatedAt: now,
        title: String(item.title).slice(0, 200),
        category: String(item.category || '').slice(0, 60),
        level: String(item.level || '').slice(0, 40),
        duration: String(item.duration || '').slice(0, 40),
        description: String(item.description || '').slice(0, 500),
        thumbIcon: String(item.thumbIcon || 'fas fa-book').slice(0, 80),
        color: /^#[0-9a-fA-F]{3,8}$/.test(String(item.color || '')) ? item.color : '#2c7da0',
        content: sanitizeHtml(item.content),
      };
      list.unshift(rec);
      await saveDb(db);
      return json(res, 201, { ok: true, item: publicItem(rec, user) }, cors(req));
    }

    const id = String(body?.id || '');
    const idx = list.findIndex((l) => l.id === id);
    if (idx === -1) return fail(res, cors(req), 404, 'NOT_FOUND', 'این محتوا روی سرور نیست.');
    /* نشست ادمین (نقش isAdmin) — اجازهٔ ویرایش/حذف همهٔ محتواها (پنل ادمین) */
    const adminRec = readAccounts()[user.username];
    const isAdminSession = !!(adminRec && adminRec.isAdmin);
    if (list[idx].authorUsername !== user.username && !isAdminSession) {
      return fail(res, cors(req), 403, 'FORBIDDEN', 'فقط سازندهٔ محتوا اجازهٔ این کار را دارد.');
    }

    if (action === 'delete') {
      list.splice(idx, 1);
      await saveDb(db);
      return json(res, 200, { ok: true, deleted: id }, cors(req));
    }

    // update — همراه با اجازهٔ تغییر دید (عمومی/خصوصی)
    const rawPatch = body?.item || {};
    const patch = Object.assign({}, rawPatch, {
      thumbIcon: rawPatch.thumbIcon || rawPatch.icon,
      description: rawPatch.description || rawPatch.desc,
      content: rawPatch.content || rawPatch.body,
    });
    if ('visibility' in patch && VISIBILITIES.includes(patch.visibility)) {
      list[idx].visibility = patch.visibility;
    }
    /* آخربازی‌ها: فیلدهای خودشان هم پچ می‌شود */
    if (type === 'endgames') {
      for (const f of ['title', 'level', 'description']) {
        if (f in (patch || {}) && patch[f] != null) list[idx][f] = String(patch[f]).slice(0, f === 'description' ? 500 : 200);
      }
      if ('steps' in patch && Array.isArray(patch.steps)) {
        list[idx].steps = patch.steps.slice(0, 40).map((s) => ({
          moves: Array.isArray(s?.moves) ? s.moves.slice(0, 2).map((m) => String(m).slice(0, 10)) : [],
          text: String(s?.text || '').slice(0, 500),
          arrows: Array.isArray(s?.arrows) ? s.arrows.slice(0, 6).filter((a) => /^[a-h][1-8][a-h][1-8]$/.test(String(a))) : [],
          marks: Array.isArray(s?.marks) ? s.marks.slice(0, 6).filter((m) => /^[a-h][1-8]$/.test(String(m))) : [],
        }));
      }
      list[idx].updatedAt = Date.now();
      await saveDb(db);
      return json(res, 200, { ok: true, item: publicItem(list[idx], user) }, cors(req));
    }
    /* گشایش‌ها: فیلدهای خودشان هم پچ می‌شود */
    if (type === 'openings') {
      if (patch.name != null) list[idx].name = String(patch.name).slice(0, 200);
      if (Array.isArray(patch.moves)) list[idx].moves = patch.moves.slice(0, 80).map((m) => String(m).slice(0, 20));
      if (patch.categoryCode != null) list[idx].categoryCode = String(patch.categoryCode).slice(0, 12);
      if (patch.categoryName != null) list[idx].categoryName = String(patch.categoryName).slice(0, 80);
      if (patch.thumbIcon != null) list[idx].thumbIcon = String(patch.thumbIcon).slice(0, 80);
      if (patch.color != null && /^#[0-9a-fA-F]{3,8}$/.test(String(patch.color))) list[idx].color = patch.color;
      if (Array.isArray(patch.variants)) list[idx].variants = patch.variants.slice(0, 40);
      list[idx].updatedAt = Date.now();
      await saveDb(db);
      return json(res, 200, { ok: true, item: publicItem(list[idx], user) }, cors(req));
    }
    /* 🔧 v6.3 — سقف هر فیلد همان سقفِ انتشار (توضیح ۵۰۰؛ قبلاً در ویرایش ۲۰۰ بود
       و توضیح بلند کاربر در هر ویرایش بریده می‌شد) */
    const CAPS = { title: 200, category: 60, level: 40, duration: 40, description: 500, thumbIcon: 80 };
    for (const f of ['title', 'category', 'level', 'duration', 'description', 'thumbIcon', 'content']) {
      if (f in patch && patch[f] != null) {
        list[idx][f] = f === 'content'
          ? sanitizeHtml(patch[f])
          : String(patch[f]).slice(0, CAPS[f] || 200);
      }
    }
    if ('color' in patch && /^#[0-9a-fA-F]{3,8}$/.test(String(patch.color || ''))) list[idx].color = patch.color;
    list[idx].updatedAt = Date.now();
    await saveDb(db);
    return json(res, 200, { ok: true, item: publicItem(list[idx], user) }, cors(req));
  }));
}

/* 🔗 اشتراک کش با پنل ادمین — ویرایش/حذف ادمین بلافاصله در /api/community/content دیده می‌شود */
export { loadDb as loadCommunityDb, saveDb as saveCommunityDb, publicItem };
