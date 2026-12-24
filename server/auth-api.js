/**
 * ChessHub 2.0 — روت‌های احراز هویت (POST /api/v1/auth/*)
 * امنیت لایه دوم (روت‌ها):
 *  • CSRF: فقط same-origin (Origin/Referer یا Sec-Fetch-Site) + Content-Type JSON
 *  • کوکی نشست HttpOnly — توکن هرگز در پاسخ JSON نمی‌رود
 *  • تغییر رمز نیازمند نشست معتبر
 */
import {
  isAppOrigin,
  registerAccount,
  loginAccount,
  changePassword,
  setEmail,
  securityInfo,
  verifyToken,
  tokenFromReq,
  issueToken,
  TOKEN_TTL_MS,
  sessionCookie,
  clearSessionCookie,
  publicProfile,
  isSameOrigin,
  isHttps,
  readJsonBody,
  readAccounts,
} from './auth.js';
import { sendJson } from './router.js';
import { clientIp } from './security.js';

/* 🔧 v6.3 — «من کی‌ام» پروفایل کامل را برمی‌گرداند (نام + نقش ادمین + آواتار).
   قبلاً فقط name می‌رفت → بعد از تعویض صفحه/بوت مجدد، لینک پنل ادمین و
   ویرایش ادمینی گم می‌شد. */
function publicProfileFromToken(payload) {
  try {
    const rec = readAccounts()[payload.u];
    if (rec) return publicProfile(rec);
  } catch (_e) { /* حساب حذف شده؟ — به شکل قدیمی ادامه بده */ }
  return { name: payload.n, isAdmin: false };
}

function setCookieHeader(res, cookie) {
  const prev = res.getHeader('set-cookie');
  res.setHeader('set-cookie', prev ? [].concat(prev, cookie) : cookie);
}

/* کوکی نشانگرِ نشست (غیر HttpOnly) — کلاینت بدون درخواستِ بیهوده هم می‌فهمد
   نشست هست یا نه؛ ارورهای ۴۰۱ بی‌دلیل در کنسول مهمان‌ها نمی‌آید */
function sessionMarker(maxAge) {
  return 'chesshub_logged_in=1; Max-Age=' + maxAge + '; Path=/; SameSite=Lax';
}
function clearSessionMarker() {
  return 'chesshub_logged_in=; Max-Age=0; Path=/; SameSite=Lax';
}

export function registerAuthRoutes(router, corsOrigin) {
  const guard = (handler) => async (req, res, params, requestId) => {
    // فقط POST با بدنه JSON و same-origin — ضد CSRF
    if (!isSameOrigin(req)) {
      return sendJson(res, 403, { ok: false, error: { code: 'CSRF', message: 'درخواست از دامنه دیگر مجاز نیست.' } }, requestId, corsOrigin);
    }
    const ctype = String(req.headers['content-type'] || '');
    if (!ctype.includes('application/json')) {
      return sendJson(res, 415, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'Content-Type باید application/json باشد.' } }, requestId, corsOrigin);
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return sendJson(res, e.statusCode || 400, { ok: false, error: { code: 'VALIDATION_ERROR', message: 'بدنه درخواست نامعتبر است.' } }, requestId, corsOrigin);
    }
    return handler(req, res, body, requestId);
  };

  // ثبت‌نام
  router.add(
    'POST',
    '/api/v1/auth/register',
    guard(async (req, res, body, requestId) => {
      const r = registerAccount(body.name, body.password, body.email);
      if (!r.ok) {
        return sendJson(res, r.status || 400, { ok: false, error: { code: r.status === 409 ? 'CONFLICT' : 'VALIDATION_ERROR', message: r.error } }, requestId, corsOrigin);
      }
      setCookieHeader(res, sessionCookie(r.token, isHttps(req)));
      setCookieHeader(res, sessionMarker(Math.floor(TOKEN_TTL_MS / 1000)));
      /* 🔧 v6.1 — اپ‌ها (اندروید/ویندوز) کوکیِ دامنهٔ سرور را نمی‌بینند؛
         توکن حتماً در بدنه برگردد تا نشست بین صفحه‌ها با localStorage بماند */
      const withToken = (req.headers['x-cookie-blocked'] === '1' || isAppOrigin(req.headers.origin, req))
        ? { token: r.token } : {};
      return sendJson(res, 201, { ok: true, data: { user: publicProfile(r.record), ...withToken }, meta: { requestId } }, requestId, corsOrigin);
    })
  );

  // ورود
  router.add(
    'POST',
    '/api/v1/auth/login',
    guard(async (req, res, body, requestId) => {
      const r = loginAccount(body.identifier ?? body.name, body.password, clientIp(req));
      if (!r.ok) {
        return sendJson(res, r.status || 401, { ok: false, error: { code: r.status === 423 ? 'LOCKED' : 'INVALID_CREDENTIALS', message: r.error } }, requestId, corsOrigin);
      }
      // «مرا به خاطر بسپار» — پیش‌فرض روشن (رفتار قبلی: ۳۰ روز)
      setCookieHeader(res, sessionCookie(r.token, isHttps(req), body.remember !== false));
      setCookieHeader(res, sessionMarker(Math.floor(TOKEN_TTL_MS / 1000)));
      // توکن فقط وقتی در بدنه می‌آید که کلاینت کوکیِ بلاک‌شده را اعلام کرده باشد
      // (محیط iframe با کوکی ثالث بسته) — در حالت عادی توکن فقط در کوکی HttpOnly است
      /* 🔧 v6.1 — اپ‌ها (اندروید/ویندوز) کوکیِ دامنهٔ سرور را نمی‌بینند؛
         توکن حتماً در بدنه برگردد تا نشست بین صفحه‌ها با localStorage بماند */
      const withToken = (req.headers['x-cookie-blocked'] === '1' || isAppOrigin(req.headers.origin, req))
        ? { token: r.token } : {};
      return sendJson(res, 200, { ok: true, data: { user: publicProfile(r.record), ...withToken }, meta: { requestId } }, requestId, corsOrigin);
    })
  );

  // خروج — کوکی باطل می‌شود
  router.add(
    'POST',
    '/api/v1/auth/logout',
    guard(async (req, res, _body, requestId) => {
      setCookieHeader(res, clearSessionCookie(isHttps(req)));
      setCookieHeader(res, clearSessionMarker());
      return sendJson(res, 200, { ok: true, data: { loggedOut: true }, meta: { requestId } }, requestId, corsOrigin);
    })
  );

  // من کاروم؟ — پروفایل امن بدون salt/hash/email
  router.add('GET', '/api/v1/auth/me', (req, res, _params, requestId) => {
    const payload = verifyToken(tokenFromReq(req));
    if (!payload) {
      return sendJson(res, 401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'وارد نشده‌ای.' } }, requestId, corsOrigin);
    }
    /* 🔑 v6.2.1 — نشست لغزان: وقتی کمتر از نصف عمر توکن مانده، توکن تازه
       صادر و در کوکی و بدنهٔ پاسخ (renewedToken) می‌رود؛ کلاینت آن را در
       خزانهٔ نشست ذخیره می‌کند. کاربر فعّال دیگر هرگز بیرون نمی‌افتد. */
    let renewedToken = null;
    try {
      if (payload.exp - Date.now() < TOKEN_TTL_MS / 2) {
        renewedToken = issueToken(payload.n || payload.u);
        setCookieHeader(res, sessionCookie(renewedToken, isHttps(req)));
        setCookieHeader(res, sessionMarker(Math.floor(TOKEN_TTL_MS / 1000)));
      }
    } catch (_e) { /* تمدید شکست خورد؟ نشست فعلی سالم می‌ماند */ }
    const data = { user: publicProfileFromToken(payload) };
    if (renewedToken) data.renewedToken = renewedToken;
    return sendJson(res, 200, { ok: true, data, meta: { requestId } }, requestId, corsOrigin);
  });

  // تغییر رمز — نیازمند نشست معتبر
  /* 🔑 v5.3 — وضعیت امنیتی حساب برای صفحهٔ «امنیت» منوی پروفایل */
  router.add(
    'GET',
    '/api/v1/auth/security',
    (req, res, _params, requestId) => {
      const payload = verifyToken(tokenFromReq(req));
      if (!payload) {
        return sendJson(res, 401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'اول وارد شو.' } }, requestId, corsOrigin);
      }
      const info = securityInfo(payload);
      if (!info) {
        return sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'حساب پیدا نشد.' } }, requestId, corsOrigin);
      }
      return sendJson(res, 200, { ok: true, data: info, meta: { requestId } }, requestId, corsOrigin);
    }
  );
  router.add(
    'POST',
    '/api/v1/auth/security/email',
    guard(async (req, res, body, requestId) => {
      const payload = verifyToken(tokenFromReq(req));
      if (!payload) {
        return sendJson(res, 401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'اول وارد شو.' } }, requestId, corsOrigin);
      }
      const r = setEmail(payload, body.email, body.currentPassword);
      if (!r.ok) {
        return sendJson(res, r.status || 400, { ok: false, error: { code: r.status === 401 ? 'INVALID_CREDENTIALS' : 'VALIDATION_ERROR', message: r.error } }, requestId, corsOrigin);
      }
      return sendJson(res, 200, { ok: true, data: { email: r.email, saved: true }, meta: { requestId } }, requestId, corsOrigin);
    })
  );
  router.add(
    'POST',
    '/api/v1/auth/change-password',
    guard(async (req, res, body, requestId) => {
      const payload = verifyToken(tokenFromReq(req));
      if (!payload) {
        return sendJson(res, 401, { ok: false, error: { code: 'UNAUTHENTICATED', message: 'اول وارد شو.' } }, requestId, corsOrigin);
      }
      const r = changePassword(payload, body.currentPassword, body.newPassword);
      if (!r.ok) {
        return sendJson(res, r.status || 400, { ok: false, error: { code: r.status === 401 ? 'INVALID_CREDENTIALS' : 'VALIDATION_ERROR', message: r.error } }, requestId, corsOrigin);
      }
      // نشست تازه با همان کلید — توکن جدید صادر می‌شود
      setCookieHeader(res, sessionCookie(issueToken(payload.n), isHttps(req)));
      return sendJson(res, 200, { ok: true, data: { changed: true }, meta: { requestId } }, requestId, corsOrigin);
    })
  );
}
