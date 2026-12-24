/* ChessHub — hotfix.js v2 | اصلاحات زندهٔ اپ‌ها (بدون نصب مجدد)
   ▶ این نسخه: خزانهٔ نشست — پایان بیرون‌اندازی کاربران از حساب.
   offline-core این فایل را در <head> اجرا می‌کند (قبل از site.js) */
(function () {
  "use strict";
  var HF_VERSION = 2;
  try { if (window.CH_HOTFIX_VER && window.CH_HOTFIX_VER >= HF_VERSION) return; window.CH_HOTFIX_VER = HF_VERSION; } catch (e) { return; }

  var KEY = "chesshub_session_token";
  var VAULT_COOKIE = "chesshub_sess";
  var ME_KEY = "chesshub_me";
  var PROFILE_KEY = "chesshub_profile";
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
      if (token) document.cookie = VAULT_COOKIE + "=" + encodeURIComponent(token) +
        "; Max-Age=" + VAULT_MAX_AGE + "; path=/; SameSite=Lax";
      else document.cookie = VAULT_COOKIE + "=; Max-Age=0; path=/; SameSite=Lax";
    } catch (e) {}
  }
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
      if (val === undefined) { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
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
  function current() {
    var m = lsJson(ME_KEY);
    if (m && m.data && m.data.user) return m.data.user;
    return lsJson(PROFILE_KEY);
  }
  restore(); /* 🔑 بازیابی توکن از خزانه — قبل از بوت site.js */

  window.ChessHubSessionVault = {
    restore: restore, save: save, clear: clear, current: current, readCookie: readCookie,
  };
  if (!window.ChessHubAuth || !window.ChessHubAuth._applyLogin) {
    window.ChessHubAuth = {
      token: function () { return restore(); },
      current: current,
      _applyLogin: function (o) { if (o && o.token) save(o.token, o.profile || null); },
      _forceClear: function () { clear(); lsJson(ME_KEY, null); },
    };
  }
})();
