/* ═══════════════════════════════════════════════════════════════
   ♛ ChessHub — article-coop.js v1
   ─────────────────────────────────────────────────────────────
   محیط «همکاری در مقالات» — هم‌سبک با همکاری در دروس (lesson-coop):
     • دروازهٔ ورود: انتشار فقط با حساب کاربری (مهمان اجازه ندارد)
     • فرم نوشتن + پیش‌نمایش زنده + شمارش کلمه
     • انتشار عمومی/خصوصی، ویرایش (?edit=<id>) و حذف مقاله‌های خودت
   همهٔ ذخیره‌ها از همان مسیر رسمی /api/community/publish (CommunityHub)
   می‌روند — متن خام ذخیره می‌شود و رندر همیشه سمت کلاینت با escape
   کامل انجام می‌شود (ضد XSS).
   ═══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const $ = function (id) { return document.getElementById(id); };
  const FA = "0123456789";
  const fa = function (n) { return String(n).replace(/\d/g, function (d) { return FA[+d]; }); };

  const COOP_ICONS = [
    "fas fa-book-open", "fas fa-chess-queen", "fas fa-chess-king", "fas fa-chess-rook",
    "fas fa-chess-bishop", "fas fa-chess-knight", "fas fa-chess-pawn", "fas fa-chess-board",
    "fas fa-flag-checkered", "fas fa-crown", "fas fa-shield-alt", "fas fa-bolt",
    "fas fa-fire", "fas fa-brain", "fas fa-crosshairs", "fas fa-bullseye",
    "fas fa-graduation-cap", "fas fa-puzzle-piece", "fas fa-lightbulb", "fas fa-star",
  ];
  const COOP_ICON_LABELS = {
    "fas fa-book-open": "کتاب باز (آموزش)",
    "fas fa-chess-queen": "وزیر",
    "fas fa-chess-king": "شاه",
    "fas fa-chess-rook": "رخ",
    "fas fa-chess-bishop": "فیل",
    "fas fa-chess-knight": "اسب",
    "fas fa-chess-pawn": "پیاده",
    "fas fa-chess-board": "صفحهٔ شطرنج",
    "fas fa-flag-checkered": "پایان بازی",
    "fas fa-crown": "تاج (قهرمانی)",
    "fas fa-shield-alt": "سپر (دفاع)",
    "fas fa-bolt": "برق (سرعت)",
    "fas fa-fire": "آتش (حمله)",
    "fas fa-brain": "مغز (استراتژی)",
    "fas fa-crosshairs": "نشانه‌گیری (تاکتیک)",
    "fas fa-bullseye": "هدف",
    "fas fa-graduation-cap": "کلاه فارغ‌التحصیلی (یادگیری)",
    "fas fa-puzzle-piece": "پازل",
    "fas fa-lightbulb": "لامپ (نکته)",
    "fas fa-star": "ستاره",
  };

  function escapeHtml(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  /* متن سرور escape شده است؛ قبل از نشستن در textarea باز می‌شود تا هر
     بار ذخیره یک لایه escape اضافه نکند */
  function unescapeEntities(s) {
    return String(s == null ? "" : s)
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
      .replace(/&amp;/g, "&");
  }

  /* همان قالب‌بندی صفحهٔ مقالات — فرار کامل + تیتر/فهرست/نقل‌قول/پررنگ/خط */
  function formatUserBody(raw) {
    const bold = function (s) {
      return s.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    };
    const lines = String(raw || "").split(/\r?\n/);
    let html = "";
    let inList = false;
    let inQuote = false;
    const closeList = function () { if (inList) { html += "</ul>"; inList = false; } };
    const closeQuote = function () { if (inQuote) { html += "</blockquote>"; inQuote = false; } };
    lines.forEach(function (line) {
      const t = line.trim();
      if (!t) { closeList(); closeQuote(); return; }
      if (/^-{3,}$/.test(t)) { closeList(); closeQuote(); html += "<hr>"; return; }
      if (t.indexOf("###") === 0) {
        closeList(); closeQuote();
        html += "<h3>" + bold(escapeHtml(t.slice(3).trim())) + "</h3>";
      } else if (t.indexOf("##") === 0) {
        closeList(); closeQuote();
        html += "<h2>" + bold(escapeHtml(t.slice(2).trim())) + "</h2>";
      } else if (t.indexOf("> ") === 0 || t === ">") {
        closeList();
        if (!inQuote) { html += '<blockquote class="art-quote">'; inQuote = true; }
        html += "<p>" + bold(escapeHtml(t.slice(1).trim())) + "</p>";
      } else if (t.indexOf("-") === 0) {
        closeQuote();
        if (!inList) { html += "<ul>"; inList = true; }
        html += "<li>" + bold(escapeHtml(t.slice(1).trim())) + "</li>";
      } else {
        closeList(); closeQuote();
        html += "<p>" + bold(escapeHtml(t)) + "</p>";
      }
    });
    closeList(); closeQuote();
    return html;
  }

  /* ---------- توست ---------- */
  function toast(msg) {
    if (window.ChessHubToast && typeof window.ChessHubToast.show === "function") {
      window.ChessHubToast.show(msg); return;
    }
    let el = document.querySelector(".settings-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "settings-toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 3000);
  }

  /* ---------- نشست ---------- */
  function sessionHeaders(extra) {
    const h = Object.assign({ "cache": "no-store" }, extra || {});
    const tk = (window.ChessHubAuth && ChessHubAuth.token && ChessHubAuth.token()) ||
      (typeof window.ChessHubSessionToken === "function" ? window.ChessHubSessionToken() : "");
    if (tk) h["x-session-token"] = tk;
    if (window.ChessHubCookiesBlocked) h["x-cookie-blocked"] = "1";
    return h;
  }

  function fetchMe() {
    return fetch("/api/v1/auth/me", { headers: sessionHeaders() })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return (j && j.data && j.data.user) || null; })
      .catch(function () { return null; });
  }

  /* ---------- وضعیت ---------- */
  const state = { me: null, editing: null, mine: [] };

  function isAdmin() {
    const u = state.me || (window.ChessHubAuth && ChessHubAuth.current ? ChessHubAuth.current() : null);
    return !!u && (u.isAdmin === true ||
      String(u.name || "").trim().toLowerCase() === "team chesshub");
  }

  function showGate(show) {
    $("coopGate").hidden = !show;
    $("coopForm").hidden = show;
  }

  /* ---------- فرم ---------- */
  /* 🔧 v6.4 — گرید آیکن گرافیکی هم‌سبک دروس */
  function initIconSelect() {
    const grid = $("acIconGrid");
    const hidden = $("acIcon");
    if (!grid || !hidden) return;
    COOP_ICONS.forEach(function (ic) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "icon-btn" + (ic === hidden.value ? " active" : "");
      b.title = COOP_ICON_LABELS[ic] || ic;
      b.innerHTML = '<i class="' + ic + '"></i>';
      b.addEventListener("click", function () {
        hidden.value = ic;
        grid.querySelectorAll(".icon-btn").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active");
      });
      grid.appendChild(b);
    });
  }
  function updateIconPreview() {
    const grid = $("acIconGrid");
    const hidden = $("acIcon");
    if (!grid || !hidden) return;
    grid.querySelectorAll(".icon-btn").forEach(function (b, i) {
      b.classList.toggle("active", COOP_ICONS[i] === hidden.value);
    });
  }

  /* 🔧 v6.4 — تول‌بار ویرایشگر: کاربر علامت تایپ نمی‌کند */
  function initEditorToolbar() {
    const bar = $("acToolbar");
    const ta = $("acBody");
    if (!bar || !ta) return;
    function currentLineRange() {
      const start = ta.value.lastIndexOf("\n", ta.selectionStart - 1) + 1;
      let end = ta.value.indexOf("\n", ta.selectionStart);
      if (end === -1) end = ta.value.length;
      return [start, end];
    }
    function setLine(prefixes) {
      const [s, e] = currentLineRange();
      let line = ta.value.slice(s, e);
      line = line.replace(/^(#{2,3}|-|>)\s*/, "");
      if (prefixes) line = prefixes + line;
      ta.setRangeText(line, s, e, "end");
      renderPreview();
      ta.focus();
    }
    bar.querySelectorAll(".tool-btn[data-tag]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const tag = btn.dataset.tag;
        const [s, e] = currentLineRange();
        const line = ta.value.slice(s, e);
        if (tag === "h2") setLine(line.indexOf("## ") === 0 ? null : "## ");
        else if (tag === "h3") setLine(line.indexOf("### ") === 0 ? null : "### ");
        else if (tag === "ul") setLine(line.indexOf("- ") === 0 ? null : "- ");
        else if (tag === "quote") setLine(line.indexOf("> ") === 0 ? null : "> ");
        else if (tag === "p") setLine(null);
        else if (tag === "hr") {
          ta.setRangeText("\n----------\n", ta.selectionEnd, ta.selectionEnd, "end");
          renderPreview();
          ta.focus();
        } else if (tag === "b") {
          const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
          if (sel) {
            const wrapped = sel.replace(/^\*\*(.*)\*\*$/, "$1") === sel
              ? "**" + sel + "**"
              : sel.replace(/^\*\*(.*)\*\*$/, "$1");
            ta.setRangeText(wrapped, ta.selectionStart, ta.selectionEnd, "end");
          } else {
            ta.setRangeText("****", ta.selectionStart, ta.selectionStart, "end");
          }
          renderPreview();
          ta.focus();
        }
      });
    });
  }

  function renderPreview() {
    const raw = $("acBody").value.trim();
    const words = raw.split(/\s+/).filter(Boolean).length;
    $("acWords").textContent = fa(words) + " کلمه";
    const box = $("acPreview");
    if (!raw) {
      box.className = "ac-preview empty";
      box.innerHTML = '<i class="fas fa-feather-pointed"></i> شروع به نوشتن کن تا پیش‌نمایش همین‌جا ساخته شود';
      return;
    }
    box.className = "ac-preview";
    box.innerHTML = '<article class="a-prose">' + formatUserBody(raw) + "</article>";
  }

  function getVisibility() {
    const el = document.querySelector('input[name="acVis"]:checked');
    return el && el.value === "private" ? "private" : "public";
  }

  function setVisibility(v) {
    document.querySelectorAll('input[name="acVis"]').forEach(function (r) { r.checked = r.value === v; });
  }

  function setEditMode(item) {
    state.editing = item || null;
    if (item) {
      $("acAuthor").value = item.author || "";
      $("acCat").value = item.category || "سایر";
      $("acIcon").value = item.thumbIcon || item.icon || COOP_ICONS[0];
      updateIconPreview();
      $("acTitle").value = item.title || "";
      $("acDesc").value = item.description || "";
      $("acBody").value = unescapeEntities(item.content || "");
      setVisibility(item.visibility || "public");
      $("acEditNote").hidden = false;
      $("acEditTitle").textContent = item.title || "";
      $("acPublish").innerHTML = '<i class="fas fa-save"></i> ذخیره تغییرات';
      $("acPublishHint").textContent = "تغییرات روی نسخهٔ منتشرشدهٔ فعلی ذخیره می‌شود";
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      $("acEditNote").hidden = true;
      $("acPublish").innerHTML = '<i class="fas fa-paper-plane"></i> انتشار برای همه';
      $("acPublishHint").textContent = "مقاله بلافاصله برای همهٔ کاربران سایت نمایش داده می‌شود";
    }
    renderPreview();
  }

  function resetForm() {
    ["acTitle", "acDesc", "acBody"].forEach(function (id) { $(id).value = ""; });
    $("acCat").value = "مبانی";
    $("acIcon").value = COOP_ICONS[0];
    updateIconPreview();
    setVisibility("public");
    setEditMode(null);
    renderPreview();
  }

  /* ---------- انتشار / ویرایش / حذف ---------- */
  function validate() {
    const title = $("acTitle").value.trim();
    const desc = $("acDesc").value.trim();
    const body = $("acBody").value.trim();
    if (title.length < 5) return "عنوان مقاله خیلی کوتاه است";
    if (desc.length < 10) return "توضیح کوتاه را بنویس — روی کارت مقاله نمایش داده می‌شود";
    if (body.length < 50) return "متن مقاله خیلی کوتاه است — حداقل چند پاراگراف بنویس";
    return null;
  }

  function publish() {
    const bad = validate();
    if (bad) return toast("⚠️ " + bad);
    const isEdit = !!state.editing;
    const btn = $("acPublish");
    const payload = {
      title: $("acTitle").value.trim(),
      category: $("acCat").value,
      icon: $("acIcon").value || COOP_ICONS[0],
      desc: $("acDesc").value.trim(),
      body: $("acBody").value.trim(),
      visibility: getVisibility(),
    };
    const editId = isEdit ? (state.editing.serverId || state.editing.id) : null;
    btn.disabled = true;
    const oldHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> ' + (isEdit ? "در حال ذخیره…" : "در حال انتشار…");
    CommunityHub.save("articles", isEdit ? "update" : "publish", editId, payload)
      .then(function () {
        toast(isEdit
          ? "✏️ تغییرات ذخیره شد — نسخهٔ جدید برای همه نمایش داده می‌شود"
          : "🌍 مقاله‌ات منتشر شد — الان در صفحهٔ مقالات قابل مشاهده است!");
        resetForm();
        return loadMine(true);
      })
      .catch(function (err) {
        toast((isEdit ? "ذخیره نشد: " : "انتشار نشد: ") + (err.message || "خطای نامشخص"));
      })
      .finally(function () {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
        setEditMode(state.editing); // بازگرداندن متن دکمه/حالت
      });
  }

  function removeArticle(item) {
    if (!confirm("مقالهٔ «" + item.title + "» برای همیشه حذف شود؟")) return;
    CommunityHub.save("articles", "delete", item.serverId || item.id, {})
      .then(function () {
        toast("🗑 مقاله حذف شد");
        if (state.editing && String(state.editing.id) === String(item.id)) resetForm();
        return loadMine(true);
      })
      .catch(function (err) { toast("حذف نشد: " + (err.message || "خطای نامشخص")); });
  }

  /* ---------- مقاله‌های من ---------- */
  function loadMine(force) {
    const listEl = $("acMineList");
    if (!window.CommunityHub || !CommunityHub.fetchAll) return Promise.resolve();
    return CommunityHub.fetchAll(force === true)
      .then(function (c) {
        const me = state.me || {};
        const admin = isAdmin();
        state.mine = (c.articles || []).filter(function (a) {
          return admin || a.owned === true ||
            (!!me.name && a.author === me.name);
        });
        listEl.innerHTML = "";
        if (!state.mine.length) {
          listEl.innerHTML = '<small style="color:#8a94a8">هنوز مقاله‌ای منتشر نکرده‌ای — اولین مقاله‌ات را بالای صفحه بنویس.</small>';
          return;
        }
        state.mine.forEach(function (a) {
          const row = document.createElement("div");
          row.className = "ac-mine-item";
          row.innerHTML =
            '<b title="' + escapeHtml(a.title) + '">' + escapeHtml(a.title) + "</b>" +
            '<span class="ac-badge' + (a.visibility === "private" ? " private" : "") + '">' +
            (a.visibility === "private" ? "خصوصی" : "عمومی") + "</span>" +
            '<button type="button" class="btn btn-sm-primary" data-edit="' + escapeHtml(a.id) + '"><i class="fas fa-pen"></i> ویرایش</button>' +
            '<button type="button" class="btn btn-sm-warning" data-del="' + escapeHtml(a.id) + '"><i class="fas fa-trash-alt"></i> حذف</button>';
          row.querySelector("[data-edit]").addEventListener("click", function () {
            setEditMode(a);
            $("acTitle").focus();
          });
          row.querySelector("[data-del]").addEventListener("click", function () { removeArticle(a); });
          listEl.appendChild(row);
        });
      })
      .catch(function () {
        listEl.innerHTML = '<small style="color:#8a94a8">فهرست مقاله‌ها الان در دسترس نیست — بعداً دوباره باز کن.</small>';
      });
  }

  /* ---------- حالت ویرایش با لینک مستقیم ?edit=<id> (از پنل ادمین) ---------- */
  function tryOpenEditFromUrl() {
    let editId = null;
    try { editId = new URLSearchParams(window.location.search).get("edit"); } catch (e) {}
    if (!editId) return;
    CommunityHub.fetchAll(true).then(function (c) {
      const it = (c.articles || []).find(function (x) { return String(x.id) === String(editId); });
      if (!it) return toast("❌ مقالهٔ مورد نظر پیدا نشد");
      const canEdit = isAdmin() || it.owned === true;
      if (!canEdit) return toast("فقط سازندهٔ مقاله اجازهٔ ویرایش آن را دارد");
      setEditMode(it);
    }).catch(function () { toast("❌ خطا در واکشی مقاله"); });
  }

  /* ---------- بوت ---------- */
  function bind() {
    initIconSelect();
    initEditorToolbar();
    $("acBody").addEventListener("input", renderPreview);
    $("acPublish").addEventListener("click", publish);
    $("acReset").addEventListener("click", function () {
      if ($("acBody").value.trim() && !confirm("همهٔ فیلدهای فرم پاک شود؟")) return;
      resetForm();
    });
    $("acExitEdit").addEventListener("click", function () {
      try { history.replaceState(null, "", location.pathname); } catch (e) {}
      resetForm();
      toast("از حالت ویرایش خارج شدی");
    });
    $("coopGateLogin").addEventListener("click", function () {
      if (typeof window.__openAuthModal === "function") window.__openAuthModal("login");
    });
  }

  function boot() {
    bind();
    renderPreview();
    fetchMe().then(function (u) {
      if (!u) { showGate(true); return; }
      state.me = u;
      showGate(false);
      $("acAuthor").value = u.name || "";
      loadMine();
      tryOpenEditFromUrl();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
