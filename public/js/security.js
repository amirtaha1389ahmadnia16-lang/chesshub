/* ============================================================
   ChessHub — «امنیت» (security.html)
   v5.3 — نمایش نام کاربری، افزودن ایمیل، تغییر پسورد
   ============================================================ */
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }

  function toast(msg, ok) {
    var t = $("settingsToast");
    if (!t) return;
    t.textContent = msg;
    t.className = "settings-toast show" + (ok === false ? " err" : "");
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.className = "settings-toast"; }, 3600);
  }

  function sessionHeaders() {
    /* همان الگوی صفحات همکاری: کوکی + توکن نشست (اگر کوکی مسدود بود) */
    var h = { "content-type": "application/json" };
    try {
      if (window.ChessHubSessionToken && window.ChessHubSessionToken()) {
        h["x-session-token"] = window.ChessHubSessionToken();
      }
    } catch (e) {}
    return h;
  }

  function requireLogin() {
    toast("اول وارد حساب خود شو", false);
    if (window.__openAuthModal) window.__openAuthModal("login");
  }

  /* ---------- وضعیت فعلی حساب ---------- */
  function loadInfo() {
    fetch("/api/v1/auth/security", { cache: "no-store", headers: sessionHeaders() })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) return; // وارد نشده — صفحات با toast هدایت می‌شوند
        var d = j.data || {};
        $("secName").value = d.name || "";
        if (d.hasEmail) {
          $("secEmail").value = d.email || "";
          $("secEmailSub").textContent = "ایمیل ثبت‌شده: " + (d.email || "") + " — می‌توانی عوضش کنی";
        }
      })
      .catch(function () {});
  }

  /* ---------- ذخیرهٔ ایمیل ---------- */
  $("secEmailForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("secEmail").value.trim();
    var pw = $("secEmailPw").value;
    if (!email) return toast("ایمیل را وارد کن", false);
    if (!pw) return toast("برای تأیید، پسورد فعلی را وارد کن", false);
    var btn = $("secEmailBtn");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> در حال ذخیره…';
    fetch("/api/v1/auth/security/email", {
      method: "POST",
      headers: sessionHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ email: email, currentPassword: pw }),
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-floppy-disk"></i> ذخیرهٔ ایمیل';
        if (j && j.ok) {
          toast("✅ ایمیل ذخیره شد — از این به بعد با ایمیل هم می‌توانی وارد شوی", true);
          $("secEmailPw").value = "";
          loadInfo();
        } else {
          toast("⚠️ " + ((j && j.error && j.error.message) || "ذخیره نشد"), false);
        }
      })
      .catch(function () {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-floppy-disk"></i> ذخیرهٔ ایمیل';
        toast("⚠️ ارتباط با سرور برقرار نشد", false);
      });
  });

  /* ---------- تغییر پسورد ---------- */
  $("secPwForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var cur = $("secPwCur").value;
    var next = $("secPwNew").value;
    var next2 = $("secPwNew2").value;
    if (!cur || !next) return toast("پسورد فعلی و جدید را وارد کن", false);
    if (next.length < 6) return toast("پسورد جدید حداقل ۶ نویسه باشد", false);
    if (next !== next2) return toast("تکرار پسورد با پسورد جدید یکسان نیست", false);
    var btn = $("secPwBtn");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> در حال تغییر…';
    fetch("/api/v1/auth/change-password", {
      method: "POST",
      headers: sessionHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ currentPassword: cur, newPassword: next }),
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-key"></i> تغییر پسورد';
        if (j && j.ok) {
          toast("✅ پسورد عوض شد — از این به بعد با پسورد جدید وارد شو", true);
          $("secPwCur").value = "";
          $("secPwNew").value = "";
          $("secPwNew2").value = "";
        } else {
          toast("⚠️ " + ((j && j.error && j.error.message) || "تغییر نکرد"), false);
        }
      })
      .catch(function () {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-key"></i> تغییر پسورد';
        toast("⚠️ ارتباط با سرور برقرار نشد", false);
      });
  });

  function boot() {
    loadInfo();
    if (window.ChessHubAuth && window.ChessHubAuth.onChange) {
      var last = null;
      window.ChessHubAuth.onChange(function (u) {
        var name = u ? u.name : null;
        if (name !== last) {
          last = name;
          if (name) loadInfo();
          else $("secName").value = "";
        }
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
