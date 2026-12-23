/* ============================================
   🎓 ChessHub | منطق صفحه‌ی دروس آموزشی (v20)
   --------------------------------------------
   - منابع درس: پایه (lessons-data.js) + سرور
     (عمومی + خصوصیِ خودِ کاربر) + پیش‌نویس محلی
   - لود تدریجی: ۱۵ درس در هر مرحله با اسپینر
     (اسکرول تا انتها → ۱۵ تای بعدی)
   - «مشاهدهٔ درس» در صفحهٔ مستقل /lesson/<id> باز
     می‌شود — لازم نیست همهٔ درس‌ها بارگیری شوند
   - نوار ابزار چسبان + دکمهٔ «ساخت درس» انتهای نوار
   - آمار سربرگ: تعداد کل + «از شما» (از سرور)
   ============================================ */
(function () {
  "use strict";

  // ---------- ثابت‌ها ----------
  const STORAGE_KEY = "chesshub_user_lessons";
  const COOP_URL = "lesson-coop.html";
  const TEAM_AUTHOR = "تیم ChessHub";
  const PAGE_SIZE = 15; // هر مرحله چند درس رندر می‌شود

  const CATEGORY_CLASS = {
    "شروع بازی": "tag-opening",
    "وسط بازی": "tag-middlegame",
    "آخر بازی": "tag-endgame",
  };

  // ---------- عناصر DOM ----------
  const grid = document.getElementById("lessonsGridContainer");
  const searchInput = document.getElementById("searchLessonInput");
  const filterWrap = document.getElementById("categoryFilters");
  const moreBox = document.getElementById("lessonsMore");

  if (!grid) return;

  // ---------- وضعیت ----------
  let allLessons = [];
  let activeCat = "all";
  let searchTerm = "";
  let shownCount = 0; // چند درس تاکنون رندر شده
  let sentinel = null;
  let loadingMore = false;

  // ---------- ابزار ----------
  function loadUserLessons() {
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEY || "[]") || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function saveUserLessons(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  function currentUser() {
    return (window.ChessHubAuthor && window.ChessHubAuthor.name) || "";
  }

  /* 🔐 مالکیتِ واقعی از سرور می‌آید (فهرست mine) — نه از نامِ localStorage؛
     با خروج از حساب، آیکن ویرایش/حذف هم از روی درس‌ها برمی‌دارد */
  let myServerIds = new Set();
  let sessionOn = false;

  function refreshMine() {
    myServerIds = new Set();
    const canAsk = typeof window.ChessHubHasSession === "function" ? window.ChessHubHasSession() : false;
    if (!canAsk) { sessionOn = false; return Promise.resolve(); }
    const headers = {};
    if (window.ChessHubSessionToken && window.ChessHubSessionToken()) headers["x-session-token"] = window.ChessHubSessionToken();
    return fetch("/api/community/mine", { cache: "no-store", headers: headers })
      .then(function (r) {
        sessionOn = r.ok;
        return r.ok ? r.json() : null;
      })
      .then(function (j) {
        const items = (j && j.data && j.data.items) || [];
        items.forEach(function (it) {
          if (it && it.id != null) myServerIds.add(String(it.id));
        });
      })
      .catch(function () { /* مهمان یا خطای شبکه — بدون آیکن ویرایش */ });
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function shadeColor(hex, percent) {
    const num = parseInt(String(hex || "#2c7da0").replace("#", ""), 16);
    if (isNaN(num)) return hex;
    const clamp = (v) => Math.max(0, Math.min(255, v));
    const r = clamp((num >> 16) + Math.round(2.55 * percent));
    const g = clamp(((num >> 8) & 0x00ff) + Math.round(2.55 * percent));
    const b = clamp((num & 0x0000ff) + Math.round(2.55 * percent));
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function categoryClass(cat) {
    return CATEGORY_CLASS[cat] || "tag-middlegame";
  }

  function isOwn(lesson) {
    if (!sessionOn || lesson.isBuiltin) return false;
    if (myServerIds.has(String(lesson.id)) || (lesson.serverId && myServerIds.has(String(lesson.serverId)))) return true;
    /* پیش‌نویس محلیِ همین مرورگر (هنوز روی سرور نیست) — فقط با نشستِ فعال */
    const author = currentUser();
    return !!author && !lesson.isCommunity && lesson.author === author;
  }

  // ---------- داده ----------
  function loadAll() {
    const builtins = (window.lessons || []).map((l) =>
      Object.assign({}, l, { isBuiltin: true, author: l.author || TEAM_AUTHOR })
    );
    const users = loadUserLessons().map((l) =>
      Object.assign({}, l, { isBuiltin: false })
    );
    users.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    allLessons = users.concat(builtins);
  }

  // 🌍 واکشی از سرور — عمومی برای همه؛ خصوصی فقط اگر سازنده همان کاربر باشد
  function refreshCommunity() {
    if (!window.CommunityHub) return Promise.resolve();
    return refreshMine().then(function () { return CommunityHub.fetchAll(true); })
      .then(function (c) {
        const server = (c.lessons || []).map(function (l) {
          return Object.assign({}, l, { isBuiltin: false, isCommunity: true });
        });
        const serverIds = {};
        server.forEach(function (l) {
          serverIds[String(l.id)] = true;
          if (l.serverId) serverIds[String(l.serverId)] = true;
        });
        const drafts = loadUserLessons().filter(function (l) {
          return !serverIds[String(l.id)] && !(l.serverId && serverIds[String(l.serverId)]);
        });
        drafts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const builtins = (window.lessons || []).map((l) =>
          Object.assign({}, l, { isBuiltin: true, author: l.author || TEAM_AUTHOR })
        );
        allLessons = server.concat(drafts, builtins);
        renderGrid(true);
        renderMineStat();
      })
      .catch(function () {
        /* سرور در دسترس نیست — درس‌های محلی و پایه نمایش داده می‌شوند */
      });
  }

  /* «از شما» — از فهرست mine که refreshMine واکشی کرده؛ مهمان → محلی */
  function renderMineStat() {
    const mn = document.getElementById("statMine");
    if (!mn) return;
    if (!sessionOn) {
      mn.textContent = fa(loadUserLessons().length);
      return;
    }
    const headers = {};
    if (window.ChessHubSessionToken && window.ChessHubSessionToken()) headers["x-session-token"] = window.ChessHubSessionToken();
    fetch("/api/community/mine", { cache: "no-store", headers: headers })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        mn.textContent = fa(j && j.data && typeof j.data.count === "number" ? j.data.count : loadUserLessons().length);
      })
      .catch(function () { mn.textContent = fa(myServerIds.size); });
  }

  // ---------- فیلتر ----------
  function getFiltered() {
    const q = searchTerm.trim();
    return allLessons.filter((lesson) => {
      const okCat = activeCat === "all" || lesson.category === activeCat;
      const haystack =
        (lesson.title || "") + " " + (lesson.description || "") + " " + (lesson.author || "");
      const okSearch = !q || haystack.indexOf(q) !== -1;
      return okCat && okSearch;
    });
  }

  // 🔑 اورراید ادمین روی درس‌های پایه
  if (window.AdminOverrides && window.lessons) {
    AdminOverrides.apply("lessons", window.lessons).then(function (list) {
      const byId = {};
      list.forEach(function (l) { byId[String(l.id)] = l; });
      const arr = window.lessons;
      for (let i = arr.length - 1; i >= 0; i--) {
        const live = byId[String(arr[i].id)];
        if (!live) { arr.splice(i, 1); continue; }
        Object.assign(arr[i], live);
      }
      renderGrid(true);
    });
  }

  // ---------- رندر تدریجی ----------
  function renderChipsAndStats() {
    if (filterWrap) {
      const cats = [];
      const seen = {};
      allLessons.forEach((l) => {
        const c = l.category || "";
        if (c && !seen[c]) { seen[c] = true; cats.push(c); }
      });
      let html = '<button class="chip' + (activeCat === "all" ? " active" : "") +
        '" data-cat="all"><i class="fas fa-border-all"></i> همه</button>';
      cats.forEach((c) => {
        html += '<button class="chip' + (activeCat === c ? " active" : "") +
          '" data-cat="' + escapeHtml(c) + '">' + escapeHtml(c) + "</button>";
      });
      // «ساخت درس» همیشه انتهای نوار ابزار
      html += '<a class="chip chip-create" href="' + COOP_URL + '"><i class="fas fa-plus"></i> ساخت درس</a>';
      filterWrap.innerHTML = html;
    }
    const st = document.getElementById("statTotal");
    if (st) st.textContent = fa(allLessons.length);
    renderMineStat();
  }
  function fa(n) { return String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]); }

  function renderGrid(reset) {
    renderChipsAndStats();
    const list = getFiltered();
    if (reset) {
      grid.innerHTML = "";
      shownCount = 0;
      if (!list.length) {
        moreBox.hidden = true;
        grid.innerHTML =
          '<div class="no-result"><i class="fas fa-search"></i>هیچ درسی با این شرایط پیدا نشد؛ فیلترها را تغییر دهید یا عبارت دیگری جستجو کنید.</div>';
        return;
      }
    }
    const slice = list.slice(shownCount, shownCount + PAGE_SIZE);
    slice.forEach((lesson) => grid.appendChild(buildCard(lesson)));
    shownCount += slice.length;
    setupSentinel(list.length > shownCount);
  }

  // نگهبان اسکرول — رسیدن به انتها → اسپینر → ۱۵ تای بعدی
  function setupSentinel(hasMore) {
    if (sentinel) { sentinel.remove(); sentinel = null; }
    moreBox.hidden = true;
    if (!hasMore) return;
    sentinel = document.createElement("div");
    sentinel.className = "lessons-sentinel";
    grid.after(sentinel);
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting || loadingMore) return;
        loadingMore = true;
        moreBox.hidden = false;
        setTimeout(function () {
          renderGrid(false);
          loadingMore = false;
        }, 350); // اسپینر یک لحظه دیده شود — لود واقعی محلی است
      }, { rootMargin: "600px 0px" });
      io.observe(sentinel);
      sentinel._io = io;
    } else {
      window.addEventListener("scroll", function onScroll() {
        if (loadingMore) return;
        const r = sentinel.getBoundingClientRect();
        if (r.top < window.innerHeight + 600) {
          loadingMore = true;
          moreBox.hidden = false;
          setTimeout(function () {
            renderGrid(false);
            loadingMore = false;
          }, 350);
          if (shownCount >= getFiltered().length) window.removeEventListener("scroll", onScroll);
        }
      });
    }
  }

  function buildCard(lesson) {
    const card = document.createElement("article");
    card.className = "lesson-card";
    card.dataset.id = lesson.id;

    const own = isOwn(lesson);
    const gradient =
      "background: linear-gradient(135deg, " +
      (lesson.color || "#2c7da0") +
      ", " +
      shadeColor(lesson.color, -30) +
      ");";
    const isPrivate = lesson.visibility === "private";

    let badge = "";
    if (own && isPrivate) badge = '<span class="lesson-own-badge" style="background:rgba(100,116,139,0.92)"><i class="fas fa-eye-slash"></i> خصوصی — فقط شما</span>';
    else if (own) badge = '<span class="lesson-own-badge"><i class="fas fa-user-check"></i> درس شما</span>';
    else if (lesson.isCommunity) badge = '<span class="lesson-own-badge" style="background:rgba(16,185,129,0.9)"><i class="fas fa-globe"></i> عمومی</span>';

    card.innerHTML =
      '<div class="lesson-thumb" style="' + gradient + '">' +
      '<i class="' + escapeHtml(lesson.thumbIcon || "fas fa-book-open") + '"></i>' +
      badge +
      "</div>" +
      '<div class="lesson-content">' +
      '<div class="lesson-meta">' +
      '<span class="lesson-tag ' + categoryClass(lesson.category) + '">' + escapeHtml(lesson.category) + "</span>" +
      '<span class="lesson-level">' + escapeHtml(lesson.level) + "</span>" +
      "</div>" +
      '<h3 class="lesson-title">' + escapeHtml(lesson.title) + "</h3>" +
      '<p class="lesson-description">' + escapeHtml(lesson.description) + "</p>" +
      '<div class="lesson-author"><i class="fas fa-user-edit"></i> نویسنده: ' +
      escapeHtml(lesson.author || TEAM_AUTHOR) + "</div>" +
      '<div class="lesson-footer">' +
      '<span class="lesson-duration"><i class="far fa-clock"></i> ' + escapeHtml(lesson.duration) + "</span>" +
      '<div class="lesson-footer-left">' +
      (own
        ? '<div class="lesson-actions">' +
          '<button class="btn-act edit" title="ویرایش درس" data-act="edit"><i class="fas fa-pen"></i></button>' +
          '<button class="btn-act delete" title="حذف درس" data-act="delete"><i class="fas fa-trash-alt"></i></button>' +
          "</div>"
        : "") +
      '<button class="btn-view" data-act="view">مشاهده درس</button>' +
      "</div>" +
      "</div>" +
      "</div>";

    card.addEventListener("click", function (e) {
      const actBtn = e.target.closest("[data-act]");
      const act = actBtn ? actBtn.dataset.act : "view";
      if (act === "edit") {
        e.stopPropagation();
        editLesson(lesson);
        return;
      }
      if (act === "delete") {
        e.stopPropagation();
        deleteLesson(lesson);
        return;
      }
      // 🔗 مشاهدهٔ درون‌صفحه‌ای با لینک هش‌دار — هم‌الگو با مقالات (#a=) و گشایش‌ها (#o=)
      openLessonReader(lesson);
    });

    return card;
  }

  // ---------- عملیات کاربر ----------
  function editLesson(lesson) {
    window.location.href = COOP_URL + "?edit=" + encodeURIComponent(lesson.id);
  }

  function deleteLesson(lesson) {
    if (!confirm("درس «" + lesson.title + "» برای همیشه حذف شود؟")) return;

    if (window.CommunityHub && CommunityHub.isSynced(lesson)) {
      CommunityHub.save("lessons", "delete", lesson.serverId || lesson.id, {
        author: currentUser(),
      })
        .then(function () {
          showToast("🗑 درس از سرور هم حذف شد و برای همه قابل مشاهده نیست", "success");
        })
        .catch(function (err) {
          alert("حذف از سرور ممکن نشد: " + err.message);
          return;
        });
    }

    const list = loadUserLessons().filter((l) => String(l.id) !== String(lesson.id));
    if (!saveUserLessons(list)) {
      alert("ذخیره‌سازی ممکن نشد؛ حافظه‌ی مرورگر در دسترس نیست.");
      return;
    }
    loadAll();
    renderGrid(true);
    refreshCommunity();
  }

  function showToast(msg, kind) {
    let el = document.querySelector(".settings-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "settings-toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 2800);
  }

  // ---------- 🔗 اورلی مشاهدهٔ درس + لینک هش‌دار (#l=<id>) ----------
  const reader = document.getElementById("lessonReader");
  let currentLesson = null;
  let restoringHash = false;

  function openLessonReader(lesson) {
    if (!reader || !lesson) return;
    currentLesson = lesson;
    const tag = document.getElementById("lrvTag");
    tag.textContent = lesson.category || "درس";
    tag.style.background = lesson.color || "#2c7da0";
    document.getElementById("lrvTitle").textContent = lesson.title || "بدون عنوان";
    document.getElementById("lrvAuthor").textContent = lesson.author || TEAM_AUTHOR;
    document.getElementById("lrvLevel").textContent = lesson.level || "—";
    document.getElementById("lrvDuration").textContent = lesson.duration || "—";
    document.getElementById("lrvVisibility").hidden = lesson.visibility !== "private";
    // محتوای درس HTML غنی است و عمداً بدون فرار رندر می‌شود
    document.getElementById("lrvBody").innerHTML = lesson.content || "";
    document.getElementById("lrvHeadTitle").textContent = lesson.title || "مشاهدهٔ درس";
    reader.classList.add("open");
    document.body.style.overflow = "hidden";
    const body = reader.querySelector(".lsn-reader-body");
    if (body) body.scrollTop = 0;
    /* 🔗 لینک جدا برای هر درس — #l=<id>؛ دکمهٔ Back مرورگر اورلی را می‌بندد */
    if (!restoringHash) {
      try { history.pushState({ ls: 1 }, "", "#l=" + encodeURIComponent(lesson.id)); } catch (e) {}
    }
  }

  function closeLessonReader() {
    if (!reader) return;
    reader.classList.remove("open");
    document.body.style.overflow = "";
    currentLesson = null;
    if (!restoringHash && (location.hash || "").indexOf("#l=") === 0) {
      try { history.pushState(null, "", location.pathname + location.search); } catch (e) {}
    }
  }

  function findLessonById(id) {
    return (allLessons || []).find(
      (l) => String(l.id) === id || String(l.serverId || "") === id
    ) || null;
  }

  /* 🔗 باز کردن مستقیم لینک درس (#l=<id>) — مثل applyDeepLink گشایش‌ها */
  function applyDeepLink() {
    const m = (location.hash || "").match(/^#l=([^&]+)$/);
    if (!m) return false;
    const lesson = findLessonById(decodeURIComponent(m[1]));
    if (!lesson) return false;
    restoringHash = true;
    openLessonReader(lesson);
    restoringHash = false;
    return true;
  }

  if (reader) {
    document.getElementById("lrvClose").addEventListener("click", closeLessonReader);
    /* 🔙 دکمهٔ Back مرورگر — هم‌رفتار با دکمهٔ بستن */
    window.addEventListener("popstate", function () {
      const open = reader.classList.contains("open");
      const m = (location.hash || "").match(/^#l=([^&]+)$/);
      if (!open) { applyDeepLink(); return; }
      if (!m) closeLessonReader();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && reader.classList.contains("open")) closeLessonReader();
    });
  }

  // ---------- رویدادها ----------
  filterWrap.addEventListener("click", function (e) {
    const chip = e.target.closest(".chip");
    if (!chip || chip.classList.contains("chip-create")) return;
    filterWrap.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    activeCat = chip.dataset.cat || "all";
    renderGrid(true);
  });

  searchInput.addEventListener("input", function () {
    searchTerm = searchInput.value;
    renderGrid(true);
  });

  // همگام‌سازی اگر در تب دیگری درسی منتشر/ویرایش شود
  window.addEventListener("storage", function (e) {
    if (e.key === STORAGE_KEY) {
      loadAll();
      renderGrid(true);
    }
  });

  // ---------- نوار ابزار ----------
  // چسبیدن نوار حالا فقط با CSS (position: sticky) انجام می‌شود —
  // بدون JS تا در هیچ مرورگری خراب یا وابسته به اسکریپت نباشد

  // ---------- شروع ----------
  loadAll();
  renderGrid(true);
  refreshCommunity().then(function () { setTimeout(applyDeepLink, 80); });

  // پیوند قدیمی /lessons?lesson=<id> → لینک جدید هش‌دار
  try {
    const q = new URLSearchParams(location.search).get("lesson");
    if (q) history.replaceState(null, "", "#l=" + encodeURIComponent(q));
  } catch (e) {}
  /* 🔗 باز کردن مستقیم لینک درس — با تأخیر کوتاه تا فهرست آماده شود */
  setTimeout(applyDeepLink, 60);
})();
