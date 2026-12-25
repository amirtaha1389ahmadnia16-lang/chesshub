/**
 * ♟️ ChessHub — home.js | صفحهٔ اصلی
 * --------------------------------------------
 * هر بخش فقط با دادهٔ واقعی مخزن کار می‌کند:
 *  • به‌روزرسانی‌ها: js/updates-data.js (تاریخچهٔ واقعی پروژه)
 *  • درس‌ها: js/lessons-data.js — 7 درس آخر، 3 کارت در هر نما + فلش‌ها
 *  • پازل روز: data/puzzles-daily.js — همان ایندکسِ صفحهٔ /puzzle (jalaliInfo)
 *  • بازی زنده: فقط با پاسخ واقعی سرور؛ در نبود بازی → پیام خالی
 */
(function () {
  "use strict";

  const faDigits = "0123456789";
  const fa = (n) => String(n); /* ارقام انگلیسی */

  /* ============ 1) به‌روزرسانی‌ها — 5 مورد آخر ============ */
  function renderUpdates() {
    const host = document.getElementById("updatesList");
    if (!host) return;
    const list = (window.CHESSHUB_UPDATES || []).slice(0, 5);
    host.innerHTML = list
      .map(
        (u) =>
          '<div class="update-row"><time>' + u.date + "</time>" +
          "<b>" + u.title + "</b><small>" + u.desc + "</small></div>"
      )
      .join("");
  }

  /* ============ 2) کاروسل درس‌ها — همیشه ۷ درس آخر، خودکار ============
     منابع (مثل خود صفحهٔ دروس): درس‌های منتشرشدهٔ کاربران روی سرور +
     پیش‌نویس‌های محلی + درس‌های پایه (با اورراید ادمین).
     نیازی به ویرایش دستی نیست؛ هر درس تازه‌ای که منتشر شود خودکار
     جای قدیمی‌ها را در این بخش می‌گیرد. تعداد کارت واکنش‌گراست:
     دسکتاپ 3، تبلت 2، موبایل 1 (+peek). */
  const LC = { start: 2, step: 1 };

  function visibleCount() {
    const w = window.innerWidth;
    if (w <= 640) return 1;
    if (w <= 1080) return 2;
    return 3;
  }

  function lessonTime(l) {
    return l.createdAt || 0;
  }

  function lessonSortKey(l) {
    // جدیدترین اول: تاریخ انتشار، سپس شناسهٔ بزرگ‌تر
    return { t: lessonTime(l), id: Number(l.id) || 0, isBase: !!l.isBuiltin };
  }

  function lessonNewer(a, b) {
    const ka = lessonSortKey(a), kb = lessonSortKey(b);
    if (ka.isBase !== kb.isBase) return !ka.isBase; // درس‌های کاربر جلوتر
    if (ka.t !== kb.t) return ka.t > kb.t;
    return ka.id > kb.id;
  }

  function lessonSet() {
    const all = (window.lessons || []).slice();
    return all.sort(lessonNewer).slice(0, 7);
  }

  /* همگام‌سازی با منبع واقعی صفحهٔ دروس — سرور + پیش‌نویس + اورراید ادمین */
  function refreshLessonSources() {
    if (!window.AdminOverrides) return;
    Promise.resolve(window.AdminOverrides.load ? window.AdminOverrides.load() : {})
      .then(function (ov) {
        const m = (ov && ov.lessons) || {};
        const base = (window.lessons || []).map(function (l) {
          const patch = m[String(l.id)];
          return patch === null ? null : Object.assign({}, l, patch || {});
        }).filter(Boolean);
        if (!window.CommunityHub || !CommunityHub.fetchAll) return base;
        return CommunityHub.fetchAll()
          .then(function (c) {
            const server = ((c && c.lessons) || [])
              .filter(function (l) { return l.visibility !== 'private'; }) // خصوصی فقط برای سازنده در صفحهٔ دروس
              .map(function (l) {
                return Object.assign({}, l, { isBuiltin: false, isCommunity: true });
              });
            const srvIds = {};
            server.forEach(function (l) {
              srvIds[String(l.id)] = true;
              if (l.serverId) srvIds[String(l.serverId)] = true;
            });
            let drafts = [];
            try {
              drafts = JSON.parse(localStorage.getItem("chesshub_user_lessons") || "[]");
            } catch (e) { drafts = []; }
            drafts = drafts.filter(function (l) {
              return !srvIds[String(l.id)] && !(l.serverId && srvIds[String(l.serverId)]);
            });
            return server.concat(drafts, base);
          })
          .catch(function () { return base; });
      })
      .then(function (list) {
        if (Array.isArray(list) && list.length) {
          window.lessons = list;
          renderCarousel();
        }
      })
      .catch(function () {});
  }

  function slideMeta(l) {
    return (
      (l.level ? '<span class="lv">' + l.level + "</span>" : "") +
      (l.duration ? "<span>" + l.duration + "</span>" : "")
    );
  }

  function renderCarousel() {
    const track = document.getElementById("lcTrack");
    if (!track) return;
    const items = lessonSet();
    // هیچ درس واقعی موجود نیست → empty state کوچک و بدون کنترل کاروسل
    if (!items.length) {
      const carousel = document.getElementById("lessonsCarousel");
      carousel.innerHTML =
        '<p style="margin:0;font-size:0.78rem;color:var(--text-light);font-weight:700;">در حال حاضر درسی منتشر نشده است.</p>';
      return;
    }
    track.innerHTML = items
      .map(
        (l) =>
          '<a class="lesson-slide" href="/lessons?lesson=' + l.id + '">' +
          '<span class="lc-thumb" style="background:' + (l.color || "#3b82f6") + '">' +
          '<i class="' + (l.thumbIcon || "fas fa-book") + '"></i></span>' +
          '<span class="lc-body"><b>' + l.title + "</b>" +
          '<span class="lc-meta">' + slideMeta(l) + "</span></span></a>"
      )
      .join("");
    updateCarousel();
  }

  function slideStepPx() {
    const track = document.getElementById("lcTrack");
    const first = track && track.children[0];
    if (!first) return 0;
    return first.getBoundingClientRect().width + 8; // 8px = gap
  }

  function updateCarousel() {
    const track = document.getElementById("lcTrack");
    const prev = document.getElementById("lcPrev");
    const next = document.getElementById("lcNext");
    if (!track) return;
    const n = track.children.length;
    const visible = visibleCount();
    const maxStart = Math.max(0, n - visible);
    LC.start = Math.min(Math.max(0, LC.start), maxStart);
    // RTL: کارت‌های بعدی در سمت چپ فیزیکی‌اند → ترک به راست جابه‌جا می‌شود
    track.style.transform = "translateX(" + LC.start * slideStepPx() + "px)";
    if (prev) prev.disabled = LC.start <= 0;
    if (next) next.disabled = LC.start >= maxStart;
  }

  function initCarousel() {
    renderCarousel();
    const prev = document.getElementById("lcPrev");
    const next = document.getElementById("lcNext");
    if (prev) prev.addEventListener("click", () => { LC.start -= LC.step; updateCarousel(); });
    if (next) next.addEventListener("click", () => { LC.start += LC.step; updateCarousel(); });
    initSwipe();
    window.addEventListener("resize", () => { updateCarousel(); equalizeFeatHeight(); });
  }

  /* سوایپ افقی — با حفظ دسترسی دکمه‌ها؛ پس از کشیدن، کلیک کارت نادیده گرفته می‌شود */
  function initSwipe() {
    const viewport = document.querySelector(".lc-viewport");
    const track = document.getElementById("lcTrack");
    if (!viewport || !track) return;
    let startX = 0, startY = 0, dx = 0, dragging = false, moved = false;
    viewport.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      dragging = true; moved = false;
      startX = e.clientX; startY = e.clientY; dx = 0;
      track.classList.add("dragging");
    });
    viewport.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      if (Math.abs(dx) > 10 || Math.abs(e.clientY - startY) > 10) moved = true;
      if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(e.clientY - startY)) e.preventDefault();
    });
    const finish = () => {
      if (!dragging) return;
      dragging = false;
      track.classList.remove("dragging");
      if (Math.abs(dx) > 40 && Math.abs(dx) > 30) {
        // RTL: کشیدن به چپ (dx منفی) → بعدی؛ کشیدن به راست → قبلی
        LC.start += dx < 0 ? LC.step : -LC.step;
        updateCarousel();
      }
      dx = 0;
    };
    viewport.addEventListener("pointerup", finish);
    viewport.addEventListener("pointercancel", finish);
    viewport.addEventListener("pointerleave", finish);
    // پس از سوایپ واقعی، پرش کلیک روی کارت‌ها متوقف شود
    track.addEventListener(
      "click",
      (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } },
      true
    );
  }

  /* ============ 2ب) هم‌ارتفاعی «امکانات اصلی» با بخش مسابقات (فقط دسکتاپ) ============ */
  // ارتفاع مرجع = ارتفاع طبیعی محتوای مسابقات داخل قاب؛ شبکهٔ 4×2 با ردیف‌های 1fr در همان ارتفاع.
  function equalizeFeatHeight() {
    const blocks = document.querySelector(".feat-blocks");
    const tour = document.querySelector(".tour-box");
    if (!blocks || !tour) return;
    if (window.innerWidth <= 1080) {
      blocks.style.height = "";
      blocks.classList.remove("tight");
      return;
    }
    // قاب مسابقات flex-column است؛ کشیدنِ flex را موقتاً برداریم تا ارتفاع طبیعی به دست آید
    tour.style.flex = "0 0 auto";
    const target = tour.offsetHeight;
    tour.style.flex = "";
    blocks.style.height = target + "px";
    blocks.classList.add("tight");
  }

  /* ============ 2ج) کادر «بازی‌های زنده» = هم‌اندازهٔ کادر پازل روز ============ */
  function equalizeLiveHeight() {
    /* در ایندکس کلاس panel روی خود .area-live است — هر دو حالت پوشش داده شود */
    const live = document.querySelector(".area-live.panel") || document.querySelector(".area-live .panel") || document.querySelector(".area-live");
    const puzzle = document.querySelector(".puzzle-mini");
    if (!live || !puzzle) return;
    if (window.innerWidth <= 1080) {
      live.style.height = "";
      return;
    }
    live.style.height = Math.round(puzzle.getBoundingClientRect().height) + "px";
  }

  /* ============ 3) پازل روز — پیش‌نمایش کوچک و کلیک‌شدنی ============ */
  // دقیقاً همان فرمول انتخاب صفحهٔ /puzzle (js/puzzle.js → jalaliInfo)
  function pickDailyPuzzle() {
    const list = window.PUZZLES_DAILY || [];
    if (!list.length) return null;
    const now = new Date();
    const J = window.Jalali;
    let dayNumber = 0;
    let label = "";
    if (J && J.toJalaali) {
      const j = J.toJalaali(now.getFullYear(), now.getMonth() + 1, now.getDate());
      dayNumber = (j.jy - 1404) * 366 + j.jm * 30 + j.jd;
      label = J.format(j);
    } else {
      dayNumber = Math.floor(now.getTime() / 86400000);
    }
    const idx = Math.abs(dayNumber) % list.length;
    return { puzzle: list[idx], label: label };
  }

  function parseFen(fen) {
    const rows = fen.split(" ")[0].split("/");
    const board = []; // board[rank0..7][file0..7] — rank0 = ردیف 8
    rows.forEach((row) => {
      const cells = [];
      for (const ch of row) {
        if (/\d/.test(ch)) {
          for (let i = 0; i < +ch; i++) cells.push(".");
        } else {
          cells.push(ch);
        }
      }
      board.push(cells);
    });
    return board;
  }

  function applyFirstMove(board, uci) {
    // حرکت اول = حرکت حریف (همهٔ پازل‌های مخزن حرکت ساده‌اند — بدون قلعه/ترفیع)
    const from = [8 - +uci[1], uci.charCodeAt(0) - 97];
    const to = [8 - +uci[3], uci.charCodeAt(2) - 97];
    board[to[0]][to[1]] = board[from[0]][from[1]];
    board[from[0]][from[1]] = ".";
  }

  function renderPuzzleMini() {
    const boardEl = document.getElementById("pmBoard");
    if (!boardEl || !window.ChessHub) return;
    const picked = pickDailyPuzzle();
    if (!picked || !picked.puzzle) return;
    const p = picked.puzzle;

    const rating = document.getElementById("pmRating");
    if (rating) rating.textContent = "امتیاز " + fa(p.rating || "—");
    const themes = document.getElementById("pmThemes");
    if (themes && p.themes) themes.textContent = p.themes.slice(0, 2).join("، ");

    const board = parseFen(p.fen);
    if (p.moves && p.moves.length) applyFirstMove(board, p.moves[0]);

    const flip = p.userColor === "black";
    const U = ChessHub.ChessUtils;
    U.loadPieces().then(() => {
      boardEl.innerHTML = "";
      for (let visR = 0; visR < 8; visR++) {
        for (let visF = 0; visF < 8; visF++) {
          const r = flip ? 7 - visR : visR;
          const f = flip ? 7 - visF : visF;
          const sq = document.createElement("div");
          sq.className = "square " + ((r + f) % 2 === 1 ? "dark" : "light");
          const ch = board[r][f];
          if (ch !== ".") {
            const code = (ch === ch.toUpperCase() ? "w" : "b") + ch.toLowerCase();
            const img = document.createElement("img");
            img.className = "piece-img";
            img.alt = "";
            img.draggable = false;
            const cached = U.getPieceImage(code);
            img.src = cached ? cached.src : "images/pieces/" + ChessHub.getCurrentPieceSet() + "/" + code + ".png";
            sq.appendChild(img);
          }
          boardEl.appendChild(sq);
        }
      }
    });
  }

  /* ============ 4) بازی‌های زنده — فقط با دادهٔ واقعی سرور ============ */
  async function renderLiveGames() {
    const box = document.getElementById("liveBox");
    if (!box) return;
    try {
      const r = await fetch("/api/live-games", { cache: "no-store" });
      if (!r.ok) return; // هنوز مسیری وجود ندارد → پیام خالی می‌ماند
      const j = await r.json().catch(() => null);
      const games = (j && (j.data || j).games) || [];
      if (!games.length) return;
      // بازی واقعی در جریان است — فقط نام‌ها، ساعت‌ها و وضعیت واقعی رندر می‌شود
      const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
      const safeHref = (u) => (typeof u === "string" && u.charAt(0) === "/" && u.charAt(1) !== "/" ? u : "/online");
      box.innerHTML =
        '<div class="live-list">' +
        games
          .map(
            (g) =>
              '<a class="live-item" href="' + esc(safeHref(g.url)) + '">' +
              "<span><b>" + esc(g.white) + "</b><small>در برابر " + esc(g.black) + " — " + esc(g.status || "در جریان") + "</small></span>" +
              '<span class="lv-clock">' + esc(g.clockWhite || "") + " / " + esc(g.clockBlack || "") + "</span></a>"
          )
          .join("") +
        "</div>";
    } catch (e) {
      /* بدون سرور بازی زنده — پیام خالی می‌ماند */
    }
  }

  /* ============ بوت ============ */
  function boot() {
    renderUpdates();
    initCarousel();
    refreshLessonSources(); // ۷ درس آخر همیشه از منبع واقعی — خودکار
    renderPuzzleMini();
    renderLiveGames();
    equalizeFeatHeight();
    equalizeLiveHeight();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(equalizeFeatHeight);
      document.fonts.ready.then(equalizeLiveHeight);
    }
    window.addEventListener("resize", equalizeLiveHeight);
    // ارتفاع پازل بعد از لود تخته عوض می‌شود — ناظر تغییر اندازه
    if (window.ResizeObserver) {
      const pz = document.querySelector(".puzzle-mini");
      if (pz) new ResizeObserver(equalizeLiveHeight).observe(pz);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
