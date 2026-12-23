/**
 * ChessHub — lesson-view.js | صفحهٔ مستقل مشاهدهٔ یک درس (/lesson/<id>)
 * درس از دو منبع می‌آید: درس‌های پایه (lessons-data.js) و درس‌های
 * کاربران روی سرور (عمومی + خصوصیِ خودِ کاربر). محتوای درس این‌جا
 * تنهایی لود می‌شود — کاربر لازم نیست همهٔ درس‌ها را بارگیری کند.
 */
(function () {
  "use strict";

  const TEAM_AUTHOR = "تیم ChessHub";
  // شناسهٔ درس: اول پارامتر نشانی (?lesson= یا ?id=) وگرنه مسیر زیبا (/lesson/<id>)
  const id = (() => {
    try {
      const q = new URLSearchParams(location.search);
      const fromQuery = (q.get("lesson") || q.get("id") || "").trim();
      if (fromQuery) return decodeURIComponent(fromQuery);
    } catch (e) {}
    const seg = decodeURIComponent(location.pathname.split("/").pop() || "").trim();
    return seg.replace(/\.html$/i, ""); // پشتیبانی از lesson.html بدون پارامتر
  })();

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function fail(msg) {
    document.getElementById("lessonLoad").hidden = true;
    const nf = document.getElementById("lessonNotFound");
    if (msg) document.getElementById("lessonNotFoundText").textContent = msg;
    nf.hidden = false;
    document.title = "درس پیدا نشد | ChessHub";
  }

  function render(l, isPrivate) {
    document.getElementById("lessonLoad").hidden = true;
    document.getElementById("lessonNotFound").hidden = true;
    const viewer = document.getElementById("lessonViewer");
    document.getElementById("lvTag").textContent = l.category || "درس";
    document.getElementById("lvTag").style.background = l.color || "#2c7da0";
    document.getElementById("lvTitle").textContent = l.title || "بدون عنوان";
    document.getElementById("lvAuthor").textContent = l.author || TEAM_AUTHOR;
    document.getElementById("lvLevel").textContent = l.level || "—";
    document.getElementById("lvDuration").textContent = l.duration || "—";
    const vis = document.getElementById("lvVisibility");
    vis.hidden = !isPrivate;
    // محتوای درس HTML غنی ساخته‌شده با ویرایشگر است و عمداً بدون فرار رندر می‌شود
    document.getElementById("lvBody").innerHTML = l.content || "";
    viewer.hidden = false;
    document.title = (l.title || "درس") + " | ChessHub";
  }

  function fromBuiltin(numericId) {
    const list = Array.isArray(window.lessons) ? window.lessons : [];
    return list.map((l) => Object.assign({}, l, { author: l.author || TEAM_AUTHOR }))
      .find((l) => String(l.id) === String(numericId)) || null;
  }

  async function fromServer() {
    try {
      const r = await fetch("/api/community/content", { cache: "no-store" });
      if (!r.ok) return null;
      const j = await r.json();
      const list = (j && (j.lessons || (j.data && j.data.lessons))) || [];
      return list.find((l) => String(l.id) === id) || null;
    } catch (e) {
      return null;
    }
  }

  async function boot() {
    if (!id) return fail("نشانی درس ناقص است.");
    const builtin = fromBuiltin(id);
    if (builtin) return render(builtin, false);
    const srv = await fromServer();
    if (srv) {
      // خصوصی فقط برای سازنده از سرور می‌آید — اینجا فقط نمایش وضعیت است
      return render(srv, srv.visibility === "private");
    }
    fail("ممکن است حذف شده، خصوصی باشد یا نشانی اشتباه باشد.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
