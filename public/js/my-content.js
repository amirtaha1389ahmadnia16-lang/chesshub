/* ============================================================
   ChessHub — «محتوای من» (my-content.html)
   v5.3 — لیست محتوای منتشرشدهٔ خود کاربر + ویرایش/حذف
   ============================================================ */
(function () {
  "use strict";

  var TYPES = {
    lessons: { label: "درس", edit: "/lesson-coop?edit=", view: "/lessons?lesson=" },
    openings: { label: "گشایش", edit: "/opening-coop?edit=", view: "/openings" },
    articles: { label: "مقاله", edit: "/articles?edit=", view: "/articles" },
  };

  function $(id) { return document.getElementById(id); }

  function toast(msg, ok) {
    var t = $("settingsToast");
    if (!t) return;
    t.textContent = msg;
    t.className = "settings-toast show" + (ok === false ? " err" : "");
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.className = "settings-toast"; }, 3200);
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

  function faNum(n) {
    return String(n).replace(/\d/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[d]; });
  }

  var currentType = "lessons";
  var cache = {};

  function load(type) {
    currentType = type;
    var list = $("mcList");
    list.innerHTML = '<div class="mc-empty"><i class="fas fa-spinner fa-spin"></i> در حال بارگذاری…</div>';
    fetch("/api/community/mine?type=" + type, { cache: "no-store", headers: sessionHeaders() })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok) {
          list.innerHTML =
            '<div class="mc-empty"><i class="fas fa-right-to-bracket"></i> برای دیدن محتوای خودت اول وارد حساب شو' +
            '<button class="sec-btn mc-login" id="mcLogin">ورود / ثبت‌نام</button></div>';
          var b = $("mcLogin");
          if (b) b.addEventListener("click", function () { if (window.__openAuthModal) window.__openAuthModal("login"); });
          return;
        }
        var items = (j.data && j.data.items) || [];
        cache[type] = items;
        var cnt = $("cnt-" + type);
        if (cnt) cnt.textContent = faNum(items.length);
        render(items);
      })
      .catch(function () {
        list.innerHTML = '<div class="mc-empty"><i class="fas fa-wifi"></i> ارتباط با سرور برقرار نشد — دوباره تلاش کن</div>';
      });
  }

  function render(items) {
    var list = $("mcList");
    if (!items.length) {
      var where =
        currentType === "lessons" ? "/lesson-coop" :
        currentType === "openings" ? "/opening-coop" : "/articles?write=1";
      list.innerHTML =
        '<div class="mc-empty"><i class="fas fa-feather"></i> هنوز چیزی منتشر نکردی' +
        '<a class="sec-btn mc-login" href="' + where + '">اولین ' + TYPES[currentType].label + "ت را بساز</a></div>";
      return;
    }
    list.innerHTML = "";
    items.forEach(function (it) {
      var row = document.createElement("div");
      row.className = "mc-row";
      var t = TYPES[currentType];
      var vis =
        it.visibility === "private"
          ? '<span class="ap-pill warn">خصوصی</span>'
          : '<span class="ap-pill ok">عمومی</span>';
      row.innerHTML =
        '<div class="mc-info"><b>' + escapeHtml(it.title || it.name || "بدون عنوان") + "</b>" + vis + "</div>" +
        '<div class="mc-actions">' +
        '<a class="sec-btn sm" href="' + t.view + encodeURIComponent(it.id) + '"><i class="fas fa-eye"></i> مشاهده</a>' +
        '<a class="sec-btn sm ghost" href="' + t.edit + encodeURIComponent(it.id) + '"><i class="fas fa-pen"></i> ویرایش</a>' +
        '<button type="button" class="sec-btn sm danger" data-del="' + escapeHtml(it.id) + '"><i class="fas fa-trash-alt"></i> حذف</button>' +
        "</div>";
      list.appendChild(row);
    });
    list.querySelectorAll("button[data-del]").forEach(function (b) {
      b.addEventListener("click", function () { removeItem(b.dataset.del, b); });
    });
  }

  function removeItem(id, btn) {
    if (!confirm("این " + TYPES[currentType].label + " برای همیشه حذف شود؟")) return;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> …';
    fetch("/api/community/publish", {
      method: "POST",
      headers: sessionHeaders(),
      credentials: "same-origin",
      body: JSON.stringify({ type: currentType, action: "delete", id: id }),
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          toast("✅ حذف شد", true);
          load(currentType);
        } else {
          toast("⚠️ " + ((j && j.error && j.error.message) || "حذف نشد"), false);
          btn.disabled = false;
          btn.innerHTML = '<i class="fas fa-trash-alt"></i> حذف';
        }
      })
      .catch(function () {
        toast("⚠️ ارتباط با سرور برقرار نشد", false);
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-trash-alt"></i> حذف';
      });
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* تب‌ها */
  document.querySelectorAll(".mc-tab").forEach(function (b) {
    b.addEventListener("click", function () {
      document.querySelectorAll(".mc-tab").forEach(function (x) { x.classList.remove("active"); });
      b.classList.add("active");
      load(b.dataset.type);
    });
  });

  function boot() {
    /* اگر وارد نشده، بعد از ورود خودکار دوباره لود می‌شود */
    if (window.ChessHubAuth && window.ChessHubAuth.onChange) {
      var last = null;
      window.ChessHubAuth.onChange(function (u) {
        var name = u ? u.name : null;
        if (name !== last) { last = name; load(currentType); }
      });
    }
    load("lessons");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
