/* ═══════════════════════════════════════════════════════════════
   ♛ ChessHub — auth.js v6.2.1 | خزانهٔ نشست (Session Vault)
   ─────────────────────────────────────────────────────────────
   چرا ساخته شد؟ توکن نشست فقط در localStorage بود و localStorage به
   «مبدأ» وصل است:
     • در اپ ویندوز، پورت سرور محلی هر اجرا عوض می‌شد → مبدأ تازه →
       localStorage خالی → کاربر هر بار از حساب بیرون می‌افتاد.
     • فایل auth.js (فالبک نشست) هم مد‌ها ۴۰۴ بود و هرگز لود نمی‌شد.
   راه‌حل: توکن علاوه بر localStorage در «کوکیِ میزبان» هم نگه داشته
   می‌شود — کوکی به پورت وصل نیست، پس با تغییر پورت/مبدأ زنده می‌ماند.
   در هر اجرا: اگر localStorage خالی بود، توکن از خزانه برمی‌گردد.
   API:
     ChessHubSessionVault.restore()          ← بازیابی (localStorage ∪ خزانه)
     ChessHubSessionVault.save(token, user)  ← ذخیره در هر دو
     ChessHubSessionVault.clear()            ← پاک‌کردن هر دو
     ChessHubSessionVault.current()          ← آخرین کاربر شناخته‌شده (فالبک آفلاین)
     ChessHubAuth.token() / current() / _applyLogin() / _forceClear()
   site.js روی ورود/خروج _applyLogin/_forceClear را صدا می‌زند —
   پس نشست همیشه بین هر دو خزانه همگام می‌ماند.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var KEY = "chesshub_session_token";
  var VAULT_COOKIE = "chesshub_sess";
  var ME_KEY = "chesshub_me";
  var PROFILE_KEY = "chesshub_profile";
  /* عمر خزانه = ۱۲۰ روز؛ با هر ورود/تمدید تازه می‌شود */
  var VAULT_MAX_AGE = 120 * 24 * 3600;

  function readCookie(name) {
    try {
      var parts = document.cookie.split(";");
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i].trim();
        var eq = p.indexOf("=");
        if (eq > 0 && p.slice(0, eq) === name) {
          try { return decodeURIComponent(p.slice(eq + 1)) || ""; } catch (e) { return ""; }
        }
      }
    } catch (e) {}
    return "";
  }
  function writeVault(token) {
    try {
      if (token) {
        document.cookie = VAULT_COOKIE + "=" + encodeURIComponent(token) +
          "; Max-Age=" + VAULT_MAX_AGE + "; path=/; SameSite=Lax";
      } else {
        document.cookie = VAULT_COOKIE + "=; Max-Age=0; path=/; SameSite=Lax";
      }
    } catch (e) {}
  }
  /* 🔑 بازیابی: localStorage اول، خزانه دوم — و اگر خزانه پر کرد، در localStorage
     هم می‌نشیند تا همهٔ مصرف‌کننده‌ها (site.js، CommunityHub، شیم) ببینند */
  function restore() {
    var t = "";
    try { t = localStorage.getItem(KEY) || ""; } catch (e) {}
    if (!t) {
      t = readCookie(VAULT_COOKIE);
      if (t) { try { localStorage.setItem(KEY, t); } catch (e) {} }
    }
    return t;
  }
  function lsJson(key, val) {
    try {
      if (val === undefined) {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }
      if (val === null) { localStorage.removeItem(key); return null; }
      localStorage.setItem(key, JSON.stringify(val));
      return val;
    } catch (e) { return null; }
  }
  function save(token, user) {
    if (!token) return;
    try { localStorage.setItem(KEY, token); } catch (e) {}
    writeVault(token);
    if (user) {
      lsJson(ME_KEY, { ok: true, data: { user: user } });
      lsJson(PROFILE_KEY, user);
    }
  }
  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) {}
    writeVault("");
  }
  /* آخرین کاربر شناخته‌شده — وقتی سرور شلوغ/سرد است نشست به‌چشم
     «بیرون‌افتادگی» نمایش داده نمی‌شود */
  function current() {
    var m = lsJson(ME_KEY);
    if (m && m.data && m.data.user) return m.data.user;
    return lsJson(PROFILE_KEY);
  }
  /* در اولین اجرای هر صفحه اجرا می‌شود — قبل از بوت site.js */
  restore();

  window.ChessHubSessionVault = {
    restore: restore,
    save: save,
    clear: clear,
    current: current,
    readCookie: readCookie,
  };
  window.ChessHubAuth = {
    token: function () { return restore(); },
    current: current,
    /* site.js بعد از ورود/ثبت‌نام صدا می‌زند */
    _applyLogin: function (o) {
      if (o && o.token) save(o.token, o.profile || null);
    },
    /* site.js بعد از خروج صدا می‌زند */
    _forceClear: function () {
      clear();
      lsJson(ME_KEY, null);
    },
  };
})();
