/**
 * ChessHub 2.0 — سایت شطرنج تک‌سرور (پوسته full-width با الگوی چیدمان Lichess)
 * تک‌سرور بدون وابستگی: فایل استاتیک + احراز هویت + API محتوای انجمنی.
 * اجرا: node server.js
 *
 * صفحات: / /puzzle /rush /analysis /game-review /engine-game /lessons /lesson-coop
 *        /openings /opening-coop /endgames /games-database /articles /downloads /settings
 * ماژول «مربی» موقتاً از سطح عمومی کنار گذاشته شده و در archive/coach-v1/ نگهداری می‌شود.
 * (راهنمای بازگرداندن: archive/coach-v1/RESTORE.md)
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

import { Router, sendJson } from './server/router.js';
import { registerAuthRoutes } from './server/auth-api.js';
import { registerReviewRoutes } from './server/reviews-api.js';
import { registerCommunityRoutes } from './server/community-api.js';
import { registerAdminRoutes } from './server/admin-api.js';
import { registerRushRoutes } from './server/rush-api.js';
import { registerBotGamesRoutes } from './server/bot-games-api.js';
import { RateLimiter, DEFAULT_RATE_RULES, AUTH_RATE_RULES } from './server/rate-limit.js';
import { safeStaticPath, MAX_URL_LENGTH, ERROR_MESSAGES_FA, clientIp } from './server/security.js';
import { verifyToken, tokenFromReq, migrateFounderAdmin, isAppOrigin } from './server/auth.js';
/* 🔧 v5.6 — سینک دادهٔ زنده به گیت‌هاب (پایداری روی Render) */
import { initGithubSync } from './server/github-sync.js';
import { serveFile } from './server/static.js';

// ♛ ماژول بازی آنلاین — WebSocket خالص از مخزن (۲.۲۰): اتصال به همین سرور
import onlineServer from './server/online-server.cjs';

// خطای API مشترک — همان امضای قبلی؛ حالا فقط مسیرهای احراز هویت و ثابت از آن استفاده می‌کنند
function handleApiError(e, res, requestId, origin) {
  console.error('[api-error]', requestId, e && (e.stack || e.message || e));
  const payload = JSON.stringify({ ok: false, error: { code: 'INTERNAL_ERROR', message: ERROR_MESSAGES_FA.INTERNAL_ERROR }, meta: { requestId } });
  res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'access-control-allow-origin': origin });
  res.end(payload);
}

const PUBLIC_DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const CORS_ORIGIN = process.env.ALLOWED_ORIGIN ?? '*';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.zip': 'application/zip',
  '.gif': 'image/gif',
  '.pgn': 'application/x-chess-pgn',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

/* ---------- هدرهای امنیتی (برای همهٔ پاسخ‌ها) ----------
   CSP: اسکریپت/استایل inline هنوز در چند صفحه هست → 'unsafe-inline' فعلاً لازم است
   (پاک‌سازی سمت سرور لایهٔ اصلی ضد XSS است)؛ ولی بارگذاری اسکریپت از دامنه‌های دیگر،
   قاب‌شدن سایت (clickjacking)، plugin و <base> ممنوع می‌شود.
   unpkg فقط برای دانلود اختیاری موتور Stockfish، و explorer.lichess.ovh برای اکسپلورر. */
const CSP = [
  "default-src 'self'",
  /* 🔧 v6.4 — دامنهٔ خود سایت هم مجاز شد: وقتی اپ/لوکال‌هاست صفحه از سرور
     دیگری سرو می‌شود و offline-core برای پروب/hotfix به آدرس لایو وصل
     می‌شود؛ قبلاً CSP این را بلاک می‌کرد و ارور کنسول می‌آمد. */
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://chesshub-online.onrender.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data: ws: wss: https://unpkg.com https://explorer.lichess.ovh https://lichess.org https://chesshub-online.onrender.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

function setSecurityHeaders(req, res) {
  res.setHeader('content-security-policy', CSP);
  res.setHeader('x-frame-options', 'SAMEORIGIN');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('cross-origin-opener-policy', 'same-origin');
  if (String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || req.socket.encrypted) {
    res.setHeader('strict-transport-security', 'max-age=15552000');
  }
}

const router = new Router();
// مشاهدهٔ یک درس در صفحهٔ مستقل — /lesson/<id>
/* 🔗 v6.0 — لینک درس‌ها یکدست با مقالات/گشایش‌ها: هش روی صفحهٔ دروس */
router.add('GET', '/lesson/:id', async (req, res, params) => {
  const id = encodeURIComponent(String((params && params.id) || ''));
  res.writeHead(302, { location: `/lessons.html#l=${id}` });
  res.end();
});
registerAuthRoutes(router, CORS_ORIGIN);
registerReviewRoutes(router, CORS_ORIGIN);
registerCommunityRoutes(router, CORS_ORIGIN);
registerAdminRoutes(router, CORS_ORIGIN);
registerRushRoutes(router, CORS_ORIGIN);
registerBotGamesRoutes(router, CORS_ORIGIN);

const limiter = new RateLimiter([...AUTH_RATE_RULES, ...DEFAULT_RATE_RULES]);

/* 🔧 v5.7 — تشخیص مسیر /api بدون خرابکاری در url parsing اصلی */
function pathnameCheck(req) {
  try {
    const u = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    return u.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

/* robots.txt و sitemap.xml — آدرس پایه از همان درخواست ساخته می‌شود (بدون نیاز به تنظیم دامنه) */
function baseUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers.host ?? 'localhost'}`;
}
function sendText(res, type, body) {
  res.writeHead(200, { 'content-type': type, 'cache-control': 'public, max-age=3600', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}
router.add('GET', '/robots.txt', (req, res) => {
  sendText(res, 'text/plain; charset=utf-8', `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${baseUrl(req)}/sitemap.xml\n`);
});
router.add('GET', '/sitemap.xml', (req, res) => {
  const base = baseUrl(req);
  const urls = PAGES.map(([path]) => path).filter((p) => !p.includes(':'));
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((p) => `  <url><loc>${base}${p === '/' ? '/' : p}</loc></url>`).join('\n') + '\n</urlset>\n';
  sendText(res, 'application/xml; charset=utf-8', body);
});

/* بازی‌های زنده برای صفحهٔ اصلی (دادهٔ واقعی سرور آنلاین) */
router.add('GET', '/api/live-games', (req, res, _params, requestId) => {
  let games = [];
  try { games = onlineServer.liveGames(); } catch { /* سرور آنلاین بالا نیامده */ }
  sendJson(res, 200, { ok: true, data: { games } }, requestId, CORS_ORIGIN);
});

/** صفحات سایت — هر صفحه واقعی یک route صریح */
const PAGES = [
  ['/', 'index.html'],
  ['/puzzle', 'puzzle.html'],
  ['/rush', 'rush.html'],
  ['/analysis', 'analysis.html'],
  ['/game-review', 'game-review.html'],
  ['/engine-game', 'engine-game.html'],
  ['/lessons', 'lessons.html'],
  ['/lesson-coop', 'lesson-coop.html'],
  ['/openings', 'openings.html'],
  ['/opening-coop', 'opening-coop.html'],
  ['/endgames', 'endgames.html'],
  ['/online', 'online.html'],
  ['/games-database', 'games-database.html'],
  ['/articles', 'articles.html'],
  ['/article-coop', 'article-coop.html'], // محیط همکاری در مقالات — هم‌سبک با همکاری در دروس
  ['/downloads', 'downloads.html'],
  ['/app', 'download-apps.html'], // صفحهٔ دانلود اپ‌های موبایل/ویندوز
  ['/settings', 'settings.html'],
  ['/my-content', 'my-content.html'],
  ['/security', 'security.html'],
  ['/licenses', 'licenses.html'],
  ['/admin', 'admin.html'],
];
for (const [path, file] of PAGES) {
  router.add('GET', path, async (req, res, params, requestId) => {
    await serveStaticFile(req, res, requestId, join(PUBLIC_DIR, file));
  });
}

/* سلامت سرور — Health Check Path در Render */
/* مسیر سلامت قدیمی — سازگار با render.yaml و بیداربان مخزن قبلی */
/* 🔧 v5.8 — نسخهٔ اپ‌ها از public/app-offline/app-version.json؛ با هر push به گیت‌هاب
   و دیپلوی خودکار Render، اپ‌ها بنر «نسخهٔ جدید» می‌بینند */
let _appVerCache = { t: 0, v: null };
function readAppVersionFile() {
  if (Date.now() - _appVerCache.t < 30 * 1000) return _appVerCache.v;
  try {
    _appVerCache.v = JSON.parse(readFileSync(new URL('./public/app-offline/app-version.json', import.meta.url), 'utf8'));
  } catch { _appVerCache.v = null; }
  _appVerCache.t = Date.now();
  return _appVerCache.v;
}
router.add('GET', '/api/health', (req, res, params, requestId) => {
  const payload = JSON.stringify({ ok: true, data: { status: 'healthy', uptime: Math.round(process.uptime()), appUpdate: readAppVersionFile() }, meta: { requestId } });
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'access-control-allow-origin': CORS_ORIGIN });
  res.end(payload);
});
router.add('GET', '/api/v1/health', (req, res, params, requestId) => {
  const payload = JSON.stringify({ ok: true, data: { status: 'healthy', uptime: Math.round(process.uptime()) }, meta: { requestId } });
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'access-control-allow-origin': CORS_ORIGIN });
  res.end(payload);
});

/* محتوای انجمنی — فعلاً خالی؛ صفحات منتقل‌شده از داده محلی fallback می‌کنند.
   انتشار (POST) نیازمند بازمهندسی backend است و ثبت نشده. */
router.add('GET', '/api/community/content', (req, res, params, requestId) => {
  const payload = JSON.stringify({ ok: true, data: { lessons: [], openings: [], articles: [] }, meta: { requestId } });
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload), 'access-control-allow-origin': CORS_ORIGIN });
  res.end(payload);
});

async function serveStaticFile(req, res, requestId, absPath) {
  try {
    // فقط پسوندهای شناخته‌شده سرو می‌شوند (.bak/.map/.env/… هرگز) و هیچ مسیرِ «نقطه‌دار» (dotfile)
    if (/(^|[\\/])\./.test(absPath.slice(PUBLIC_DIR.length))) throw new Error('not-servable');
    /* 🔧 v6.1 — سقف ۲۵۰MB (زیپ‌های دانلود اپ ~۵۵MB بودند و ۴۰۴ می‌شدند) +
       فایل‌های zip با دانلود اجباری سرو شوند */
    const isZip = absPath.toLowerCase().endsWith('.zip');
    const served = await serveFile(req, res, absPath, {
      mime: MIME,
      maxSize: 250 * 1024 * 1024,
      headers: Object.assign(
        { 'access-control-allow-origin': CORS_ORIGIN },
        isZip ? { 'content-disposition': 'attachment' } : {}
      ),
    });
    if (!served) throw new Error('not-servable');
  } catch {
    if (!res.headersSent) fail404(res, requestId);
    else res.end();
  }
}

function fail404(res, requestId) {
  const payload = JSON.stringify({
    ok: false,
    error: { code: 'NOT_FOUND', message: ERROR_MESSAGES_FA.NOT_FOUND },
    meta: { requestId },
  });
  res.writeHead(404, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'access-control-allow-origin': CORS_ORIGIN,
  });
  res.end(payload);
}

const server = createServer(async (req, res) => {
  const requestId = randomUUID();
  setSecurityHeaders(req, res);

  /* 🔧 v5.7 — CORS پویا برای اپ‌های رسمی (پوستهٔ WebView):
     پاسخ‌های /api که با '*' جواب می‌دهند، اگر Origin درخواست از اپ‌های
     رسمی باشد، به همان اوریجن echo می‌شود + اجازهٔ کوکی (credentials). */
  const _writeHead = res.writeHead.bind(res);
  res.writeHead = function patchedWriteHead(statusCode, headers) {
    try {
      if (headers && typeof headers === 'object' && pathnameCheck(req)) {
        const o = String(req.headers.origin || '');
        /* فال‌بک: پاسخ /api بدون ACAO → '*' (پروب‌های ساده هم CORS-pass شوند) */
        if (!headers['access-control-allow-origin']) {
          headers = Object.assign({}, headers, { 'access-control-allow-origin': o || '*', vary: 'Origin' });
        }
        if (headers['access-control-allow-origin'] === '*' && isAppOrigin(o, req)) {
          headers = Object.assign({}, headers, {
            'access-control-allow-origin': o,
            'access-control-allow-credentials': 'true',
            vary: 'Origin',
          });
        }
      }
    } catch { /* بدون تغییر */ }
    return _writeHead(statusCode, headers);
  };
  /* preflight OPTIONS برای /api — مرورگرِ اپ قبل از POST با JSON می‌پرسد */
  if (req.method === 'OPTIONS' && pathnameCheck(req)) {
    const o = String(req.headers.origin || '');
    if (isAppOrigin(o, req)) {
      res.writeHead(204, {
        'access-control-allow-origin': o,
        'access-control-allow-credentials': 'true',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type,x-session-token,x-chesshub-app,x-cookie-blocked',
        'access-control-max-age': '600',
        vary: 'Origin',
      });
      res.end();
      return;
    }
  }
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const pathname = url.pathname;
  // HEAD مثل GET مسیریابی می‌شود (Node خودش بدنه را برای HEAD نمی‌فرستد) — برای health-checkها
  const method = req.method === 'HEAD' ? 'GET' : req.method;

  // فقط GET/HEAD/POST(فقط روت‌های ثبت‌شده)؛ سقف طول URL
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
    const payload = JSON.stringify({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'فقط GET و POST پشتیبانی می‌شود.' },
      meta: { requestId },
    });
    res.writeHead(405, { 'content-type': 'application/json', 'allow': 'GET, HEAD, POST' });
    res.end(payload);
    return;
  }
  if (url.href.length > MAX_URL_LENGTH) {
    fail404(res, requestId);
    return;
  }

  // rate limit بر اساس IP (پشت proxy واقعی: x-forwarded-for اولین IP)
  const ip = clientIp(req);
  const gate = limiter.check(ip, method, pathname);
  if (!gate.allowed) {
    const payload = JSON.stringify({
      ok: false,
      error: { code: 'RATE_LIMITED', message: ERROR_MESSAGES_FA.RATE_LIMITED },
      meta: { requestId },
    });
    res.writeHead(429, {
      'content-type': 'application/json; charset=utf-8',
      'retry-after': String(gate.retryAfterSec),
      'access-control-allow-origin': CORS_ORIGIN,
    });
    res.end(payload);
    return;
  }

  // مسیرهای API
  const matched = router.match(method, pathname);
  if (matched) {
    try {
      await matched.handler(req, res, matched.params, requestId);
    } catch (e) {
      handleApiError(e, res, requestId, CORS_ORIGIN);
    }
    return;
  }

  // فایل‌های استاتیک (public) — محافظت path traversal در safeStaticPath
  let decodedPath = pathname;
  try { decodedPath = decodeURIComponent(pathname); } catch { fail404(res, requestId); return; }
  const absPath = safeStaticPath(PUBLIC_DIR, decodedPath);
  if (absPath) {
    await serveStaticFile(req, res, requestId, absPath);
    return;
  }
  fail404(res, requestId);
});

// بدون خروجی stack trace به کلاینت؛ خطای سطح سرور فقط لاگ محدود
server.on('clientError', (_err, socket) => {
  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

// 🌐 WebSocket بازی آنلاین — روی همین پورت، بدون وابستگی
onlineServer.attach(server, { verifyToken, tokenFromReq, clientIp });

server.listen(PORT, HOST, () => {
/* 🔧 v5.5 — موسس ادمین می‌شود (یک‌بار) */
try { migrateFounderAdmin(); } catch {}
/* 🔧 v5.6 — Restore از گیت‌هاب + Push خودکار تغییرات */
try { initGithubSync(); } catch (e) { console.error('[sync] init failed:', e && e.message); }
  const addr = server.address();
  console.log(`ChessHub 2.0 (نسخه اول) — http://localhost:${addr.port}`);
});

// یک خطای پیش‌بینی‌نشده نباید کل سرور (و بازی‌های آنلاین جاری) را بکشد
process.on('uncaughtException', (e) => console.error('[uncaught]', e && (e.stack || e)));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e && (e.stack || e)));

export { server };
