// openings.js – دانشنامه گشایش‌ها (همراه با تخته و نمایش تعاملی)
// ------------------------------------------------------------
// نسخه حرفه‌ای:
//   - ادغام خودکار گشایش‌های منتشرشده‌ی کاربران (بخش همکاری)
//     با دیتابیس اصلی data/openings.json — هر گشایش بر اساس
//     کد دسته‌بندی (e4/d4/c4/Nf3/سایر) سر جای خودش قرار می‌گیرد
//   - نشان «نویسنده» برای گشایش‌های همکاری + دکمه ویرایش/حذف
//     فقط برای گشایش‌های خودِ کاربر (نام از js/author.js)
//   - چیپ‌های فیلتر به‌صورت خودکار از روی دیتای واقعی ساخته می‌شوند
//   - هم‌گام‌سازی بین تب‌ها با رویداد storage

(function () {
  "use strict";

  // ============================================
  // 📦 استفاده از ChessUtils (در صورت وجود)
  // ============================================
  const { pieceCodes, getCurrentPieceSet, loadPieces, getBoardColors } =
    window.ChessUtilsBound || {
      pieceCodes: {
        wk: "wk.png",
        wq: "wq.png",
        wr: "wr.png",
        wb: "wb.png",
        wn: "wn.png",
        wp: "wp.png",
        bk: "bk.png",
        bq: "bq.png",
        br: "br.png",
        bb: "bb.png",
        bn: "bn.png",
        bp: "bp.png",
      },
      getCurrentPieceSet: function () {
        try {
          const s = JSON.parse(localStorage.getItem("chesshub_settings"));
          return s?.pieceSet || "neo";
        } catch {
          return "neo";
        }
      },
      loadPieces: function () {
        return Promise.resolve();
      },
      getBoardColors: function () {
        // تم‌ها روی body تعریف می‌شوند (body.theme-X) — نه روی html
        const host = document.body || document.documentElement;
        const light =
          getComputedStyle(host).getPropertyValue("--board-light").trim() ||
          "#f0d9b5";
        const dark =
          getComputedStyle(host).getPropertyValue("--board-dark").trim() ||
          "#b58863";
        return { light, dark };
      },
    };

  // ============================================
  // 🗝️ ثابت‌های بخش همکاری
  // ============================================
  const USER_OPENINGS_KEY = "chesshub_user_openings";
  const COOP_URL = "opening-coop.html";
  const SHORT_LABELS = {
    e4: "پیاده شاه",
    d4: "پیاده وزیر",
    c4: "انگلیسی",
    Nf3: "ریتی",
    other: "سایر",
  };

  // ============================================
  // 📦 متغیرها
  // ============================================
  let openingsData = { categories: [] };
  let baseLoadFailed = false;
  let currentFilter = "all";
  let viewStack = [];
  let currentMoveIndex = 0;
  let autoInterval = null;
  let piecesLoaded = false;
  let pieceImages = {};

  const overlay = document.getElementById("mainOverlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayContent = document.getElementById("overlayContent");
  const backBtn = document.getElementById("backBtn");
  const searchInput = document.getElementById("searchInput");
  const filterWrap = document.getElementById("filterChips");

  // ---------- ابزار ----------
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function currentUser() {
    return (window.ChessHubAuthor && window.ChessHubAuthor.name) || "";
  }

  // ============================================
  // 🖼️ بارگذاری مهره‌ها
  // ============================================
  function loadPiecesLocal(force) {
    if (piecesLoaded && !force) return Promise.resolve();
    return new Promise((resolve) => {
      const set = getCurrentPieceSet();
      let loaded = 0,
        total = Object.keys(pieceCodes).length;
      pieceImages = {};
      for (const [key, filename] of Object.entries(pieceCodes)) {
        const img = new Image();
        img.onload = img.onerror = () => {
          loaded++;
          if (loaded === total) {
            piecesLoaded = true;
            resolve();
          }
        };
        img.src = `images/pieces/${set}/${filename}`;
        pieceImages[key] = img;
      }
    });
  }

  // ============================================
  // 👥 گشایش‌های کاربران (بخش همکاری)
  // ============================================
  function loadUserOpenings() {
    try {
      const list = JSON.parse(
        localStorage.getItem(USER_OPENINGS_KEY) || "[]"
      );
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  // 🌍 گشایش‌های عمومی واکشی‌شده از سرور — ساخته‌ی هر کاربر برای همه نمایش داده می‌شود
  let communityOpenings = [];

  function refreshCommunity() {
    if (!window.CommunityHub) return Promise.resolve();
    return CommunityHub.fetchAll()
      .then(function (c) {
        communityOpenings = (c.openings || []).slice();
        renderList();
      })
      .catch(function () {
        /* سرور در دسترس نیست — فقط محلی/پایه */
      });
  }

  // سیستم جایگذاری خودکار: هر گشایش کاربر بر اساس کد دسته‌بندی
  // داخل دسته‌ی همان کد از دیتابیس اصلی می‌نشیند؛ اگر دسته وجود
  // نداشته باشد، دسته‌ی جدید به‌صورت خودکار ساخته می‌شود.
  // گشایش‌های کاربر (جدیدترین اول) بالای دسته‌ی خودشان نمایش داده می‌شوند.
  function mergeAllCategories() {
    // گشایش‌های عمومی سرور + پیش‌نویس‌های محلیِ هنوزمنتشرنشده (بدون تکرار)
    const serverIds = {};
    communityOpenings.forEach(function (o) {
      serverIds[String(o.id)] = true;
    });
    const drafts = loadUserOpenings().filter(function (o) {
      if (!o || !o.name) return false;
      if (serverIds[String(o.id)]) return false;
      return !(o.serverId && serverIds[String(o.serverId)]);
    });
    const users = communityOpenings
      .concat(drafts)
      .slice()
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const cats = (openingsData.categories || []).map((c) => ({
      name: c.name,
      code: c.code,
      openings: (c.openings || []).slice(),
    }));

    // ساخت دسته‌های جدید برای کدهایی که در دیتابیس اصلی نیستند
    users.forEach((op) => {
      const exists = cats.some((c) => c.code === op.categoryCode);
      if (!exists) {
        cats.push({
          name:
            op.categoryName ||
            SHORT_LABELS[op.categoryCode] ||
            "سایر گشایش‌ها",
          code: op.categoryCode || "other",
          openings: [],
        });
      }
    });

    // درج گشایش‌های کاربر بالای دسته‌ی خودشان (جدیدترین = بالاترین)
    users
      .slice()
      .reverse()
      .forEach((op) => {
        const cat = cats.find((c) => c.code === op.categoryCode);
        cat.openings.unshift(Object.assign({}, op, { isUser: true }));
      });

    return cats;
  }

  // ============================================
  // 📥 بارگذاری داده‌ها
  // ============================================
  async function loadOpeningsJSON() {
    baseLoadFailed = false;
    try {
      const res = await fetch("data/openings.json?v=23.0");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.categories))
        throw new Error("ساختار فایل داده معتبر نیست");
      openingsData = data;
      /* 🔑 v11.32 — اورراید ادمین روی دیتابیس پایهٔ گشایش‌ها:
         پچ‌ها با اندیسِ خامِ فایل اعمال، سپس حذف‌ها از آخر به اول
         تا اندیس‌ها نلغزند (اندیس خام مرجع پایدار اورراید است) */
      if (window.AdminOverrides) {
        const ov = await AdminOverrides.load();
        const m = ov.openings || {};
        (data.categories || []).forEach(function (cat, ci) {
          const arr = cat.openings || [];
          arr.forEach(function (item, j) {
            const ov2 = m["c" + ci + "o" + j];
            if (ov2 && ov2.patch) Object.assign(item, ov2.patch);
          });
          for (let j = arr.length - 1; j >= 0; j--) {
            const ov2 = m["c" + ci + "o" + j];
            if (ov2 && ov2.deleted) arr.splice(j, 1);
          }
        });
      }
    } catch (err) {
      console.error(err);
      baseLoadFailed = true;
      openingsData = { categories: [] };
    }
    renderList();
    /* 🔗 باز کردن مستقیم لینک گشایش/واریانت (#o=نام&v=اندیس) */
    setTimeout(applyDeepLink, 60);
  }

  /* 🔗 لینک جدا — هر گشایش و واریانت آدرس خودش را دارد */
  function applyDeepLink() {
    try {
      const m = (location.hash || "").match(/^#o=([^&]+)(?:&v=(\d+))?$/);
      if (!m || !openingsData) return;
      const name = decodeURIComponent(m[1]);
      let found = null;
      (openingsData.categories || []).forEach(function (ct) {
        (ct.openings || []).forEach(function (op) {
          if (!found && op.name === name) found = { opening: op, cat: ct };
        });
      });
      if (!found || viewStack.length) return;
      if (m[2] != null) {
        const vs = found.opening.variants || [];
        const v = vs[Number(m[2])];
        if (v)
          openVariantView(
            v,
            found.opening.name,
            found.opening.author,
            Number(m[2])
          );
      } else {
        openOpeningView(found.opening, found.cat);
      }
    } catch (e) {
      console.error("🔗 applyDeepLink failed:", e);
    }
  }

  // ============================================
  // 🎨 چیپ‌های فیلتر (خودکار از روی دیتای واقعی)
  // ============================================
  function renderChips(categories) {
    if (!filterWrap) return;
    let html =
      '<button class="chip' +
      (currentFilter === "all" ? " active" : "") +
      '" data-filter="all">همه</button>';
    categories.forEach((cat) => {
      const label = SHORT_LABELS[cat.code] || cat.name || cat.code;
      html +=
        '<button class="chip' +
        (currentFilter === cat.code ? " active" : "") +
        '" data-filter="' +
        escapeHtml(cat.code) +
        '">' +
        escapeHtml(label) +
        "</button>";
    });
    // «ساخت گشایش» همیشه انتهای نوار ابزار — مثل «ساخت درس»
    html += '<a class="chip chip-create" href="' + COOP_URL + '"><i class="fas fa-plus"></i> ساخت گشایش</a>';
    filterWrap.innerHTML = html;
  }

  // ============================================
  // 🎨 رندر لیست گشایش‌ها
  // ============================================
  function fa(n) { return String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]); }

  /* «از شما» — تعداد گشایش‌های ساختهٔ خود کاربر (مهمان: پیش‌نویس محلی) */
  function renderMineStat() {
    const mn = document.getElementById("statMine");
    if (!mn) return;
    const local = loadUserOpenings().length;
    const headers = {};
    if (window.ChessHubSessionToken && window.ChessHubSessionToken())
      headers["x-session-token"] = window.ChessHubSessionToken();
    if (!(typeof window.ChessHubHasSession === "function" && window.ChessHubHasSession())) return;
    fetch("/api/community/mine?type=openings", { cache: "no-store", headers: headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        mn.textContent = fa(
          j && j.data && typeof j.data.count === "number"
            ? j.data.count
            : local
        );
      })
      .catch(() => {
        mn.textContent = fa(local);
      });
  }

  /* لود تدریجی — ۱۸ کارت در هر مرحله با IntersectionObserver */
  const BATCH = 18;
  let visibleItems = [];
  let batchCount = 0;
  const moreEl = document.getElementById("openingsMore");
  let io = null;

  function ensureObserver() {
    if (io || !moreEl) return;
    io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) appendBatch();
        });
      },
      { rootMargin: "700px" }
    );
    io.observe(moreEl);
  }

  function appendBatch() {
    const container = document.getElementById("openingsList");
    if (!container) return;
    const slice = visibleItems.slice(batchCount, batchCount + BATCH);
    slice.forEach((it) => container.appendChild(buildCard(it.op, it.cat)));
    batchCount += slice.length;
    if (moreEl) moreEl.hidden = batchCount >= visibleItems.length;
  }

  function renderList() {
    const container = document.getElementById("openingsList");
    if (!container) return;

    let categories = mergeAllCategories();
    renderChips(categories);

    /* آمار زنده — تعداد کل گشایش‌ها (دیتابیس + کاربران) */
    const st = document.getElementById("statTotal");
    if (st)
      st.textContent = fa(
        categories.reduce((s, c) => s + (c.openings || []).length, 0)
      );
    renderMineStat();

    const query = (searchInput && searchInput.value ? searchInput.value : "")
      .trim()
      .toLowerCase();

    if (currentFilter !== "all") {
      categories = categories.filter((c) => c.code === currentFilter);
    }
    if (query) {
      categories = categories
        .map((cat) => ({
          ...cat,
          openings: cat.openings.filter((op) => {
            const hay = [
              op.name || "",
              op.author || "",
              (op.moves || []).join(" "),
              (op.variants || []).map((v) => v.name || "").join(" "),
            ]
              .join(" ")
              .toLowerCase();
            return hay.indexOf(query) !== -1;
          }),
        }))
        .filter((cat) => cat.openings.length > 0);
    }

    const warning = baseLoadFailed
      ? '<div class="data-warning"><i class="fas fa-exclamation-triangle"></i> دیتابیس اصلی گشایش‌ها (data/openings.json) بارگذاری نشد؛ لطفاً فایل داده را بررسی کنید.</div>'
      : "";

    if (!categories.length) {
      visibleItems = [];
      batchCount = 0;
      if (moreEl) moreEl.hidden = true;
      container.innerHTML =
        warning +
        '<div class="no-result"><i class="fas fa-search"></i> گشایشی با این مشخصات یافت نشد.</div>';
      return;
    }

    container.innerHTML = warning;
    visibleItems = [];
    categories.forEach((cat) =>
      (cat.openings || []).forEach((op) => visibleItems.push({ op, cat }))
    );
    batchCount = 0;
    appendBatch();
    ensureObserver();
  }
  // ============================================
  // 🃏 ساخت کارت گشایش
  // ============================================
  /* رنگ هر دسته — گرادیان بندانگشتی کارت */
  const CAT_COLORS = {
    e4: ["#3b82f6", "#1d4ed8"],
    d4: ["#f59e0b", "#b45309"],
    c4: ["#10b981", "#047857"],
    Nf3: ["#8b5cf6", "#6d28d9"],
    other: ["#64748b", "#334155"],
  };

  /* 🔧 v6.4 — تختهٔ کوچک واقعی روی کارت گشایش: پوزیسیون بعد از حرکات اصلی
     با همان مجموعهٔ مهره‌های سایت رندر می‌شود؛ مهره‌ها بزرگ‌تر و سر جایشان. */
  function miniBoardDOM(moves) {
    const wrap = document.createElement("div");
    wrap.className = "op-mini-board";
    try {
      const game = new Chess();
      (moves || []).forEach(function (m) {
        try { game.move(m, { sloppy: true }); } catch (e) { /* حرکت نامعتبر — نادیده */ }
      });
      const board = game.board();
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
          const piece = board[i][j];
          const sq = document.createElement("div");
          sq.className = "mbsq " + ((i + j) % 2 === 0 ? "light" : "dark");
          if (piece) {
            const key = (piece.color === "w" ? "w" : "b") + piece.type.toLowerCase();
            const img = document.createElement("img");
            img.src = "images/pieces/" + getCurrentPieceSet() + "/" + pieceCodes[key];
            img.draggable = false;
            img.alt = "";
            sq.appendChild(img);
          }
          wrap.appendChild(sq);
        }
      }
    } catch (e) {
      wrap.classList.add("op-mini-fallback");
      wrap.innerHTML = '<i class="fas fa-chess-knight"></i>';
    }
    return wrap;
  }

  function buildCard(opening, cat) {
    const card = document.createElement("div");
    card.className = "opening-card";
    const moves = opening.moves && opening.moves.length ? opening.moves : [];
    const movesDisplay = moves.length ? moves.join(" ") : "...";
    const pair = CAT_COLORS[(cat && cat.code) || "other"] || ["#64748b", "#334155"];
    const isSpecial = (opening.variants || []).some(function (v) {
      return v && v.stats;
    });

    const authorBadge =
      opening.isUser && opening.author
        ? '<span class="author-badge" title="نویسنده‌ی این گشایش"><i class="fas fa-pen-nib"></i> ' +
          escapeHtml(opening.author) +
          "</span>"
        : "";

    /* نشان مالکیت — مثل کارت‌های دروس */
    const own =
      opening.isUser && currentUser() && opening.author === currentUser();
    const isPrivate = opening.visibility === "private";
    let ownBadge = "";
    if (own && isPrivate)
      ownBadge =
        '<span class="opening-own-badge" style="background:rgba(71,85,105,0.92)"><i class="fas fa-eye-slash"></i> خصوصی — فقط شما</span>';
    else if (own)
      ownBadge =
        '<span class="opening-own-badge"><i class="fas fa-user-check"></i> گشایش شما</span>';
    else if (opening.isUser)
      ownBadge =
        '<span class="opening-own-badge" style="background:rgba(16,185,129,0.9)"><i class="fas fa-globe"></i> عمومی</span>';

    const canManage = own;
    const userActions = canManage
      ? '<span class="card-actions">' +
        '<button class="card-action-btn edit" data-act="edit" title="ویرایش این گشایش"><i class="fas fa-edit"></i></button>' +
        '<button class="card-action-btn del" data-act="delete" title="حذف این گشایش"><i class="fas fa-trash-alt"></i></button>' +
        "</span>"
      : "";

    const vc = (opening.variants || []).length;
    const vcLabel = vc
      ? '<span class="opening-vc"><i class="fas fa-code-branch"></i> ' +
        fa(vc) +
        " واریانت</span>"
      : '<span class="opening-vc"><i class="fas fa-minus"></i> بدون واریانت</span>';

    card.innerHTML = `
      <div class="opening-thumb" style="background: linear-gradient(135deg, ${pair[0]}, ${pair[1]})">
        ${moves.length ? miniBoardDOM(moves).outerHTML : '<i class="fas fa-chess-knight"></i>'}
        ${opening.eco ? '<span class="opening-eco-badge" dir="ltr">' + escapeHtml(opening.eco) + "</span>" : ""}
        ${ownBadge}
      </div>
      <div class="opening-content">
        <div class="opening-meta">
          <span class="opening-tag">${escapeHtml((cat && cat.name) || "")}</span>
          ${vcLabel}
        </div>
        <h3 class="opening-name">${escapeHtml(opening.name)}</h3>
        <p class="opening-moves" dir="ltr">${escapeHtml(movesDisplay)}</p>
        <div class="opening-foot">
          ${authorBadge}
          ${userActions}
          <i class="fas fa-chevron-left opening-go"></i>
        </div>
      </div>
    `;

    card.addEventListener("click", function (e) {
      if (e.target.closest(".card-action-btn")) return;
      openOpeningView(opening, cat);
    });

    const editBtn = card.querySelector('.card-action-btn[data-act="edit"]');
    if (editBtn) {
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.location.href =
          COOP_URL + "?edit=" + encodeURIComponent(opening.id);
      });
    }

    const delBtn = card.querySelector('.card-action-btn[data-act="delete"]');
    if (delBtn) {
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteUserOpening(opening);
      });
    }

    return card;
  }
  function deleteUserOpening(opening) {
    if (
      !confirm(
        'گشایش «' + opening.name + "» برای همیشه حذف شود؟ این عمل قابل بازگشت نیست."
      )
    )
      return;

    // اگر روی سرور منتشر شده، از سرور هم حذف شود (فقط نویسنده)
    if (window.CommunityHub && CommunityHub.isSynced(opening)) {
      CommunityHub.save("openings", "delete", opening.serverId || opening.id, {
        author: currentUser(),
      })
        .then(function () {
          showToast("🗑 گشایش از سرور هم حذف شد", "success");
        })
        .catch(function (err) {
          alert("حذف از سرور ممکن نشد: " + err.message);
          return;
        });
    }

    const list = loadUserOpenings().filter(
      (o) => String(o.id) !== String(opening.id)
    );
    try {
      localStorage.setItem(USER_OPENINGS_KEY, JSON.stringify(list));
    } catch (e) {
      alert("ذخیره‌سازی ممکن نشد؛ حافظه‌ی مرورگر در دسترس نیست.");
      return;
    }
    communityOpenings = communityOpenings.filter(
      (o) => String(o.id) !== String(opening.id)
    );
    renderList();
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

  // ============================================
  // 🎮 Overlay و نمایش جزئیات (ناوبری چندلایه)
  // ============================================
  /* 🔗 لینک جدا برای هر گشایش و واریانت — آدرس صفحه همیشه نمای فعلی را نشان می‌دهد */
  let hashDepth = 0;

  function syncHash() {
    try {
      const cur = viewStack[viewStack.length - 1];
      if (cur && cur._hash) history.replaceState(null, "", cur._hash);
    } catch (e) {}
  }
  function clearHash() {
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {}
  }

  function pushView(view) {
    viewStack.push(view);
    if (view._hash !== undefined && view._hash) {
      /* 🔗 ورودی تاریخچهٔ واقعی — دکمهٔ Back مرورگر مثل داخل اورلی کار می‌کند */
      try {
        history.pushState({ ch: 1 }, "", view._hash);
        hashDepth++;
      } catch (e) {}
    }
    renderCurrentView();
    overlay.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function popView() {
    if (viewStack.length > 1) {
      viewStack.pop();
      renderCurrentView();
      syncHash();
    } else {
      viewStack = [];
      overlay.classList.remove("open");
      document.body.style.overflow = "";
      stopAutoPlay();
      clearHash();
    }
  }

  function renderCurrentView() {
    if (viewStack.length === 0) return;
    const current = viewStack[viewStack.length - 1];
    stopAutoPlay();
    overlayTitle.innerHTML =
      '<i class="fas fa-chess-queen"></i> ' + escapeHtml(current.title);
    overlayContent.innerHTML = current.html;
    overlayContent.scrollTop = 0;

    if (current.type === "variant") {
      setupBoard("variantBoard", current.variant.moves || []);
    } else if (current.type === "opening") {
      setupBoard("variantBoard", current.variant.moves || []);
    } else if (current.type === "game") {
      setupBoard("gameBoard", current._moves || []);
    } else if (current.type === "trap") {
      setupBoard("trapBoard", current.trap.moves || []);
    }
  }

  backBtn.addEventListener("click", function () {
    const cur = viewStack[viewStack.length - 1];
    if (cur && cur._hash && hashDepth > 0) {
      hashDepth--;
      history.back();
    } else {
      popView();
    }
  });
  /* 🔙 دکمهٔ Back مرورگر — هم‌رفتار با دکمهٔ بازگشت اورلی */
  window.addEventListener("popstate", function () {
    if (hashDepth > 0) hashDepth--;
    if (!overlay.classList.contains("open")) return;
    if (viewStack.length > 1) {
      viewStack.pop();
      renderCurrentView();
      syncHash();
    } else {
      viewStack = [];
      overlay.classList.remove("open");
      document.body.style.overflow = "";
      stopAutoPlay();
      clearHash();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") popView();
  });

  // ============================================
  // 🖼️ تخته و کنترل‌های پخش
  // ============================================
  function renderBoardDOM(containerId, moves, moveIndex) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const game = new Chess();
    for (let i = 0; i < moveIndex; i++) {
      try {
        game.move(moves[i], { sloppy: true });
      } catch (e) {
        break;
      }
    }
    const board = game.board();
    const colors = getBoardColors();
    const pieceSet = getCurrentPieceSet();

    container.innerHTML = "";
    container.style.display = "grid";
    container.style.gridTemplateColumns = "repeat(8, 1fr)";
    container.style.aspectRatio = "1 / 1";

    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const piece = board[i][j];
        const isLight = (i + j) % 2 === 0;
        const sq = document.createElement("div");
        sq.className = `square ${isLight ? "light" : "dark"}`;
        sq.dataset.square = "abcdefgh"[j] + (8 - i);
        if (piece) {
          const key =
            (piece.color === "w" ? "w" : "b") + piece.type.toLowerCase();
          const img = document.createElement("img");
          img.src = `images/pieces/${pieceSet}/${pieceCodes[key]}`;
          img.classList.add("piece-img");
          img.draggable = false;
          img.style.pointerEvents = "none";
          sq.appendChild(img);
        }
        container.appendChild(sq);
      }
    }
    /* 🔧 v11.28 — مختصات، هم‌سان با بقیهٔ صفحه‌ها */
    if (window.ChessUtils && ChessUtils.attachCoords) ChessUtils.attachCoords(container);

    /* 🔧 v6.4 — لایهٔ فلش/دایرهٔ کاربر (کلیک راست، سبک لایچس):
       روی هر پوزیسیون می‌توان فلش و دایره کشید؛ با تکرار روی همان شکل،
       رنگ عوض می‌شود و در پایان حذف می‌شود. با عوض‌شدن حرکت پاک می‌شود. */
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "op-shape-layer");
    svg.setAttribute("viewBox", "0 0 8 8");
    svg.setAttribute("preserveAspectRatio", "none");
    container.appendChild(svg);

    if (container._opShapePos !== moveIndex) {
      container._opShapePos = moveIndex;
      container._opShapes = [];
    }
    opRenderShapes(container);
    opBindShapeGestures(container);
  }

  /* ---------- فلش/دایرهٔ کاربر — ابزار داخلی ---------- */
  const OP_SHAPE_COLORS = ["#15781B", "#882020", "#003088", "#e68f00"];
  function opShapesOf(container) {
    if (!container._opShapes) container._opShapes = [];
    return container._opShapes;
  }
  function opRenderShapes(container) {
    const svg = container.querySelector(".op-shape-layer");
    if (!svg) return;
    let html = "<defs>";
    OP_SHAPE_COLORS.forEach(function (c, i) {
      html +=
        '<marker id="opah' + i + '" markerWidth="4" markerHeight="4" refX="2.2" refY="2" orient="auto">' +
        '<path d="M0,0 L4,2 L0,4 z" fill="' + c + '"></path></marker>';
    });
    html += "</defs>";
    opShapesOf(container).forEach(function (sh) {
      const ci = Math.max(0, OP_SHAPE_COLORS.indexOf(sh.color));
      if (sh.kind === "circle") {
        html +=
          '<circle class="shape-circle" cx="' + (sh.from[0] + 0.5) + '" cy="' + (sh.from[1] + 0.5) +
          '" r="0.42" stroke="' + sh.color + '"></circle>';
      } else {
        html +=
          '<line class="arrow-line" x1="' + (sh.from[0] + 0.5) + '" y1="' + (sh.from[1] + 0.5) +
          '" x2="' + (sh.to[0] + 0.5) + '" y2="' + (sh.to[1] + 0.5) +
          '" stroke="' + sh.color + '" stroke-width="0.17" marker-end="url(#opah' + ci + ')"></line>';
      }
    });
    svg.innerHTML = html;
  }
  function opBindShapeGestures(container) {
    if (container._opGesturesBound) return;
    container._opGesturesBound = true;
    let drag = null;
    const sqAt = function (ev) {
      const r = container.getBoundingClientRect();
      const col = Math.min(7, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * 8)));
      const row = Math.min(7, Math.max(0, Math.floor(((ev.clientY - r.top) / r.height) * 8)));
      return [col, row];
    };
    container.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    container.addEventListener("pointerdown", function (e) {
      if (e.button !== 2 || e.pointerType !== "mouse") return;
      drag = { from: sqAt(e) };
      try { container.setPointerCapture(e.pointerId); } catch (err) {}
    });
    container.addEventListener("pointermove", function (e) {
      if (!drag) return;
      drag.to = sqAt(e);
      const base = opShapesOf(container).filter(function (s) { return !s.preview; });
      container._opShapes = base.concat([{
        kind: drag.from[0] === drag.to[0] && drag.from[1] === drag.to[1] ? "circle" : "arrow",
        from: drag.from, to: drag.to, color: OP_SHAPE_COLORS[0], preview: true,
      }]);
      opRenderShapes(container);
    });
    container.addEventListener("pointerup", function (e) {
      if (!drag) return;
      const to = sqAt(e);
      const shapes = opShapesOf(container).filter(function (s) { return !s.preview; });
      const kind = drag.from[0] === to[0] && drag.from[1] === to[1] ? "circle" : "arrow";
      const idx = shapes.findIndex(function (s) {
        return s.kind === kind && s.from[0] === drag.from[0] && s.from[1] === drag.from[1] &&
          s.to[0] === to[0] && s.to[1] === to[1];
      });
      if (idx >= 0) {
        const ni = OP_SHAPE_COLORS.indexOf(shapes[idx].color);
        if (ni === OP_SHAPE_COLORS.length - 1) shapes.splice(idx, 1);
        else shapes[idx].color = OP_SHAPE_COLORS[ni + 1];
      } else {
        shapes.push({ kind: kind, from: drag.from, to: to, color: OP_SHAPE_COLORS[0] });
      }
      container._opShapes = shapes;
      drag = null;
      opRenderShapes(container);
    });
    container.addEventListener("pointercancel", function () {
      drag = null;
      opRenderShapes(container);
    });
  }

  function setupBoard(boardId, moves) {
    currentMoveIndex = 0;
    const total = moves.length;
    const counter = document.getElementById("moveCounter");
    if (counter) counter.textContent = `0/${Math.ceil(total / 2)}`;

    const update = () => {
      renderBoardDOM(boardId, moves, currentMoveIndex);
      if (counter)
        counter.textContent = `${Math.ceil(currentMoveIndex / 2)}/${Math.ceil(
          total / 2
        )}`;
    };

    window._first = () => {
      stopAutoPlay();
      currentMoveIndex = 0;
      update();
    };
    window._prev = () => {
      stopAutoPlay();
      if (currentMoveIndex > 0) currentMoveIndex--;
      update();
    };
    window._next = () => {
      stopAutoPlay();
      if (currentMoveIndex < total) currentMoveIndex++;
      update();
    };
    window._last = () => {
      stopAutoPlay();
      currentMoveIndex = total;
      update();
    };
    window._toggle = () => {
      const btn = document.getElementById("playPauseBtn");
      if (autoInterval) {
        stopAutoPlay();
        if (btn) btn.innerHTML = '<i class="fas fa-play"></i> شروع';
      } else {
        if (btn) btn.innerHTML = '<i class="fas fa-pause"></i> توقف';
        autoInterval = setInterval(() => {
          if (currentMoveIndex < total) {
            currentMoveIndex++;
            update();
          } else {
            stopAutoPlay();
            if (btn) btn.innerHTML = '<i class="fas fa-play"></i> شروع';
          }
        }, 1200);
      }
    };
    update();
  }

  function stopAutoPlay() {
    if (autoInterval) {
      clearInterval(autoInterval);
      autoInterval = null;
    }
    const btn = document.getElementById("playPauseBtn");
    if (btn) btn.innerHTML = '<i class="fas fa-play"></i> شروع';
  }

  // ============================================
  // 📂 باز کردن Viewها
  // ============================================
  function openVariantView(variant, openingName, author, variantIndex) {
    const hasStats = !!variant.stats;
    const hasRich = !!(
      variant.strengths ||
      variant.weaknesses ||
      variant.popularMoves ||
      variant.evaluation ||
      variant.ideas ||
      variant.endgames
    );
    const stats = variant.stats || { whiteWins: 0, blackWins: 0, draws: 0 };
    const statsTotal = stats.whiteWins + stats.blackWins + stats.draws;
    const movesDisplay = (variant.moves || []).join(" ");
    const authorCredit = author
      ? '<div class="author-credit"><i class="fas fa-pen-nib"></i> تحلیل و انتشار توسط: <strong>' +
        escapeHtml(author) +
        "</strong></div>"
      : "";

    const view = {
      type: "variant",
      title: `${openingName} – ${variant.name}`,
      variant: variant,
      _moves: variant.moves || [],
      _hash:
        "#o=" +
        encodeURIComponent(openingName) +
        (variantIndex != null && variantIndex >= 0
          ? "&v=" + variantIndex
          : ""),
      html: `
        <div class="viewer-body">
          <div class="board-wrapper">
            <div id="variantBoard" class="chessboard"></div>
            <div class="control-buttons">
              <button class="btn-sm" onclick="window._first()"><i class="fas fa-fast-backward"></i></button>
              <button class="btn-sm" onclick="window._prev()"><i class="fas fa-step-backward"></i></button>
              <button class="btn-sm primary" id="playPauseBtn" onclick="window._toggle()"><i class="fas fa-play"></i> شروع</button>
              <button class="btn-sm" onclick="window._next()"><i class="fas fa-step-forward"></i></button>
              <button class="btn-sm" onclick="window._last()"><i class="fas fa-fast-forward"></i></button>
              <span class="move-counter" id="moveCounter">0/0</span>
            </div>
          </div>
          <div class="info-wrapper">
            <div class="ov3-hero">
              <div class="ov3-hero-top">
                <h3>${escapeHtml(variant.name)}</h3>
                <span class="opening-tag">${escapeHtml(openingName)}</span>
              </div>
              <div class="ov3-moves" dir="ltr">${escapeHtml(movesDisplay)}</div>
            </div>
            ${
              hasStats && statsTotal > 0
                ? `
            <div class="ov3-stats">
              <h4><i class="fas fa-chart-simple"></i> آمار نتایج</h4>
              <div class="ov3-bar" dir="ltr">
                <span class="ov3-seg seg-w" style="width:${stats.whiteWins}%"></span>
                <span class="ov3-seg seg-d" style="width:${stats.draws}%"></span>
                <span class="ov3-seg seg-b" style="width:${stats.blackWins}%"></span>
              </div>
              <div class="ov3-legend">
                <span><i class="ov3-dot" style="background:#dfe7f2;"></i> برد سفید <b>${fa(stats.whiteWins)}٪</b></span>
                <span><i class="ov3-dot" style="background:#94a3b8;"></i> مساوی <b>${fa(stats.draws)}٪</b></span>
                <span><i class="ov3-dot" style="background:#243b5e;"></i> برد سیاه <b>${fa(stats.blackWins)}٪</b></span>
              </div>
            </div>`
                : ""
            }
            ${
              hasRich
                ? `
            <div class="ov3-grid2">
              <div class="info-card good"><h4><i class="fas fa-circle-check"></i> نقاط قوت</h4><ul class="info-list">${(variant.strengths || []).map((s) => `<li><i class="fas fa-check-circle" style="color:#166534;"></i> ${escapeHtml(s)}</li>`).join("")}</ul></div>
              <div class="info-card bad"><h4><i class="fas fa-triangle-exclamation"></i> نقاط ضعف</h4><ul class="info-list">${(variant.weaknesses || []).map((w) => `<li><i class="fas fa-times-circle" style="color:#991b1b;"></i> ${escapeHtml(w)}</li>`).join("")}</ul></div>
            </div>
            <div class="info-card"><h4><i class="fas fa-exchange-alt"></i> حرکات پرتکرار</h4>${(variant.popularMoves || []).map((pm) => `<div class="popular-move"><span>${escapeHtml(pm.san)}${pm.description ? " – " + escapeHtml(pm.description) : ""}</span><span class="move-san">${escapeHtml((pm.moves || []).join(" "))}</span></div>`).join("")}</div>
            <div class="info-card"><h4><i class="fas fa-balance-scale"></i> ارزیابی پوزیسیون</h4><p>${escapeHtml(variant.evaluation?.summary || "ارزیابی موجود نیست")} <strong>(${escapeHtml(variant.evaluation?.score || "0.0")})</strong></p></div>
            <div class="info-card"><h4><i class="fas fa-lightbulb"></i> ایده‌ها و طرح‌ها</h4><ul class="info-list">${(variant.ideas || []).map((i) => `<li><i class="fas fa-lightbulb"></i> ${escapeHtml(i)}</li>`).join("")}</ul></div>
            <div class="info-card"><h4><i class="fas fa-flag-checkered"></i> آخر بازی‌های احتمالی</h4><ul class="info-list">${(variant.endgames || []).map((e) => `<li><i class="fas fa-flag-checkered"></i> ${escapeHtml(e)}</li>`).join("")}</ul></div>
            <div class="ov3-actions">
              <button class="ov3-tile" onclick="window._openGamesList()">
                <span class="ov3-tile-ico"><i class="fas fa-chess-knight"></i></span>
                <span class="ov3-tile-txt"><b>نمونه بازی‌ها</b><small>بازی‌های شاخص ثبت‌شده برای این واریانت</small></span>
                <span class="ov3-tile-badge">${fa((variant.sampleGames || []).length)}</span>
                <i class="fas fa-angle-left ov3-tile-arrow"></i>
              </button>
              <button class="ov3-tile" onclick="window._openTrapsList()">
                <span class="ov3-tile-ico warn"><i class="fas fa-fish"></i></span>
                <span class="ov3-tile-txt"><b>تله‌ها</b><small>دام‌های معروف این واریانت که باید بشناسی</small></span>
                <span class="ov3-tile-badge">${fa((variant.traps || []).length)}</span>
                <i class="fas fa-angle-left ov3-tile-arrow"></i>
              </button>
              <button class="ov3-tile ghost" onclick="window._copyVariantLink()">
                <span class="ov3-tile-ico link"><i class="fas fa-link"></i></span>
                <span class="ov3-tile-txt"><b>کپی لینک واریانت</b><small>آدرس همین واریانت برای اشتراک‌گذاری</small></span>
                <i class="fas fa-angle-left ov3-tile-arrow"></i>
              </button>
            </div>`
                : ""
            }
            ${authorCredit}
          </div>
        </div>
      `,
    };
    pushView(view);

    window._openGamesList = () =>
      openGamesListView(
        variant.sampleGames || [],
        `${openingName} – ${variant.name}`
      );
    window._openTrapsList = () =>
      openTrapsListView(
        variant.traps || [],
        `${openingName} – ${variant.name}`
      );
    window._copyVariantLink = () => {
      try {
        const url =
          location.origin +
          location.pathname +
          (view._hash || "#o=" + encodeURIComponent(openingName));
        navigator.clipboard.writeText(url);
        const tile = overlayContent.querySelector(".ov3-tile.ghost");
        if (tile) {
          tile.classList.add("done");
          tile.querySelector(".ov3-tile-txt small").textContent =
            "لینک در کلیپ‌بورد کپی شد ✓";
          setTimeout(() => {
            tile.classList.remove("done");
            tile.querySelector(".ov3-tile-txt small").textContent =
              "آدرس همین واریانت برای اشتراک‌گذاری";
          }, 1600);
        }
      } catch (e) {}
    };
  }

  /* مشاهدهٔ خود گشایش — تخته یک‌سو، حرکات و واریانت‌ها بغلِ هم؛ صفحهٔ باز بدون کادر */
  function openOpeningView(opening, cat) {
    const moves = opening.moves || [];
    const movesDisplay = moves.join(" ");
    const variants = opening.variants || [];
    const isSpecial = (opening.variants || []).some(function (v) {
      return v && v.stats;
    });
    const authorCredit =
      opening.isUser && opening.author
        ? '<div class="author-credit"><i class="fas fa-pen-nib"></i> انتشار توسط: <strong>' +
          escapeHtml(opening.author) +
          "</strong></div>"
        : "";

    const view = {
      type: "opening",
      title: opening.name,
      variant: { moves: moves },
      _moves: moves,
      _hash: "#o=" + encodeURIComponent(opening.name),
      html: `
        <div class="viewer-body">
          <div class="board-wrapper">
            <div id="variantBoard" class="chessboard"></div>
            <div class="control-buttons">
              <button class="btn-sm" onclick="window._first()"><i class="fas fa-fast-backward"></i></button>
              <button class="btn-sm" onclick="window._prev()"><i class="fas fa-step-backward"></i></button>
              <button class="btn-sm primary" id="playPauseBtn" onclick="window._toggle()"><i class="fas fa-play"></i> شروع</button>
              <button class="btn-sm" onclick="window._next()"><i class="fas fa-step-forward"></i></button>
              <button class="btn-sm" onclick="window._last()"><i class="fas fa-fast-forward"></i></button>
              <span class="move-counter" id="moveCounter">0/0</span>
            </div>
          </div>
          <div class="info-wrapper">
            <div class="ov3-hero">
              <div class="ov3-hero-top">
                <h3>${escapeHtml(opening.name)}</h3>
                <div class="ov-meta">
                  ${opening.eco ? '<span class="ov-eco" dir="ltr">' + escapeHtml(opening.eco) + "</span>" : ""}
                  ${cat && cat.name ? '<span class="opening-tag">' + escapeHtml(cat.name) + "</span>" : ""}
                  ${isSpecial ? '<span class="opening-tag" style="background:#eef2ff;color:#4338ca;">تحلیل کامل</span>' : ""}
                </div>
              </div>
              <div class="ov3-moves" dir="ltr">${escapeHtml(movesDisplay)}</div>
            </div>
            <div class="info-card">
              <h4><i class="fas fa-code-branch"></i> واریانت‌ها (${fa(variants.length)})</h4>
              ${
                variants.length
                  ? variants
                      .map(
                        (v, i) =>
                          '<div class="ov-variant-row" data-vi="' +
                          i +
                          '"><span class="ovv-name">' +
                          escapeHtml(v.name) +
                          '</span><span class="move-san" dir="ltr">' +
                          escapeHtml((v.moves || []).join(" ")) +
                          "</span></div>"
                      )
                      .join("")
                  : '<p style="color:#5b6577; margin:0.2rem 0 0;"><i class="fas fa-info-circle"></i> واریانتی برای این گشایش ثبت نشده است.</p>'
              }
            </div>
            <div class="ov3-actions">
              <button class="ov3-tile" id="copyPgnBtn" type="button">
                <span class="ov3-tile-ico"><i class="fas fa-copy"></i></span>
                <span class="ov3-tile-txt"><b>کپی حرکات</b><small>همهٔ حرکات این گشایش در کلیپ‌بورد</small></span>
                <i class="fas fa-angle-left ov3-tile-arrow"></i>
              </button>
              <button class="ov3-tile ghost" id="copyLinkBtn" type="button">
                <span class="ov3-tile-ico link"><i class="fas fa-link"></i></span>
                <span class="ov3-tile-txt"><b>کپی لینک گشایش</b><small>آدرس همین گشایش برای اشتراک‌گذاری</small></span>
                <i class="fas fa-angle-left ov3-tile-arrow"></i>
              </button>
            </div>
            ${authorCredit}
          </div>
        </div>
      `,
    };
    pushView(view);

    overlayContent.querySelectorAll(".ov-variant-row").forEach((row) => {
      row.addEventListener("click", () => {
        const v = variants[Number(row.dataset.vi)];
        if (v) openVariantView(v, opening.name, opening.author, Number(row.dataset.vi));
      });
    });

    const cl = document.getElementById("copyLinkBtn");
    if (cl)
      cl.addEventListener("click", function () {
        try {
          navigator.clipboard.writeText(
            location.origin + location.pathname + (view._hash || "")
          );
          cl.classList.add("done");
          cl.querySelector(".ov3-tile-txt small").textContent =
            "لینک در کلیپ‌بورد کپی شد ✓";
          setTimeout(() => {
            cl.classList.remove("done");
            cl.querySelector(".ov3-tile-txt small").textContent =
              "آدرس همین گشایش برای اشتراک‌گذاری";
          }, 1600);
        } catch (e) {}
      });
    const cp = document.getElementById("copyPgnBtn");
    if (cp)
      cp.addEventListener("click", function () {
        try {
          navigator.clipboard.writeText(movesDisplay);
          cp.classList.add("done");
          cp.querySelector(".ov3-tile-txt small").textContent =
            "در کلیپ‌بورد کپی شد ✓";
          setTimeout(() => {
            cp.classList.remove("done");
            cp.querySelector(".ov3-tile-txt small").textContent =
              "همهٔ حرکات این گشایش در کلیپ‌بورد";
          }, 1600);
        } catch (e) {}
      });
  }
  /* 🎨 کلاس رنگی نتیجهٔ بازی — سفید/سیاه/مساوی */
  function gameResultClass(r) {
    const s = String(r || "");
    if (s.indexOf("1-0") !== -1) return "w";
    if (s.indexOf("0-1") !== -1) return "b";
    if (s.indexOf("1/2") !== -1) return "d";
    return "";
  }

  function openGamesListView(games, parentTitle) {
    const view = {
      type: "gamesList",
      title: `نمونه بازی‌های ${parentTitle}`,
      html: `
        <div class="ov3-listwrap">
          <div class="ov3-list-head">
            <span class="ov3-list-ico blue"><i class="fas fa-chess-knight"></i></span>
            <div>
              <h3>نمونه بازی‌ها</h3>
              <p>${fa(games.length)} بازی شاخص — ${escapeHtml(parentTitle)}</p>
            </div>
          </div>
          ${games
            .map(
              (g, i) => `
            <button class="ov3-list-item" onclick="window._openGameView(${i})">
              <span class="ov3-li-ico"><i class="fas fa-chess-king"></i></span>
              <span class="ov3-li-main">
                <b dir="ltr">${escapeHtml(g.white)} <i class="vs">vs</i> ${escapeHtml(g.black)}</b>
                <small>${g.year ? "سال " + escapeHtml(g.year) : "سال ثبت نشده"}</small>
              </span>
              ${
                g.result
                  ? '<span class="ov3-res-chip ' + gameResultClass(g.result) + '" dir="ltr">' + escapeHtml(g.result) + "</span>"
                  : ""
              }
              <i class="fas fa-angle-left ov3-tile-arrow"></i>
            </button>
          `
            )
            .join("")}
          ${
            games.length === 0
              ? '<div class="ov3-empty"><i class="fas fa-chess-knight"></i> هنوز نمونه بازی‌ای برای این واریانت ثبت نشده است.</div>'
              : ""
          }
        </div>
      `,
    };
    pushView(view);
    window._openGameView = (idx) => openGameView(games[idx], parentTitle);
  }

  function openGameView(game, parentTitle) {
    let moves = [];
    try {
      const g = new Chess();
      if (game.pgn && g.load_pgn(game.pgn)) moves = g.history();
    } catch (e) {
      console.error(e);
    }

    const view = {
      type: "game",
      title: `${game.white} vs ${game.black}`,
      _moves: moves,
      html: `
        <div class="viewer-body">
          <div class="board-wrapper">
            <div id="gameBoard" class="chessboard"></div>
            <div class="control-buttons">
              <button class="btn-sm" onclick="window._first()"><i class="fas fa-fast-backward"></i></button>
              <button class="btn-sm" onclick="window._prev()"><i class="fas fa-step-backward"></i></button>
              <button class="btn-sm primary" id="playPauseBtn" onclick="window._toggle()"><i class="fas fa-play"></i> شروع</button>
              <button class="btn-sm" onclick="window._next()"><i class="fas fa-step-forward"></i></button>
              <button class="btn-sm" onclick="window._last()"><i class="fas fa-fast-forward"></i></button>
              <span class="move-counter" id="moveCounter">0/0</span>
            </div>
          </div>
          <div class="info-wrapper">
            <div class="ov3-hero">
              <div class="ov3-hero-top">
                <h3 dir="ltr">${escapeHtml(game.white)} <i class="vs">vs</i> ${escapeHtml(game.black)}</h3>
                ${
                  game.result
                    ? '<span class="ov3-res-chip big ' + gameResultClass(game.result) + '" dir="ltr">' + escapeHtml(game.result) + "</span>"
                    : ""
                }
              </div>
              ${
                moves.length
                  ? '<div class="ov3-moves" dir="ltr">' + escapeHtml(moves.slice(0, 40).join(" ")) + (moves.length > 40 ? " …" : "") + "</div>"
                  : ""
              }
            </div>
            <div class="info-card ov3-meta-card">
              <div class="ov3-meta-row"><span><i class="fas fa-user" style="color:#3b82f6;"></i> سفید</span><b dir="ltr">${escapeHtml(game.white)}</b></div>
              <div class="ov3-meta-row"><span><i class="fas fa-user" style="color:#334155;"></i> سیاه</span><b dir="ltr">${escapeHtml(game.black)}</b></div>
              <div class="ov3-meta-row"><span><i class="fas fa-calendar"></i> سال</span><b>${escapeHtml(game.year || "—")}</b></div>
              <div class="ov3-meta-row"><span><i class="fas fa-flag"></i> نتیجه</span><b dir="ltr">${escapeHtml(game.result || "—")}</b></div>
            </div>
          </div>
        </div>
      `,
    };
    pushView(view);
  }

  function openTrapsListView(traps, parentTitle) {
    const view = {
      type: "trapsList",
      title: `تله‌های ${parentTitle}`,
      html: `
        <div class="ov3-listwrap">
          <div class="ov3-list-head">
            <span class="ov3-list-ico amber"><i class="fas fa-fish"></i></span>
            <div>
              <h3>تله‌ها</h3>
              <p>${fa(traps.length)} تله — ${escapeHtml(parentTitle)}</p>
            </div>
          </div>
          ${traps
            .map(
              (t, i) => `
            <button class="ov3-list-item trap" onclick="window._openTrapView(${i})">
              <span class="ov3-li-ico warn"><i class="fas fa-skull"></i></span>
              <span class="ov3-li-main">
                <b>${escapeHtml(t.name || "تله " + fa(i + 1))}</b>
                <small>${escapeHtml(String(t.description || "").slice(0, 72) + (String(t.description || "").length > 72 ? "…" : ""))}</small>
              </span>
              <i class="fas fa-angle-left ov3-tile-arrow"></i>
            </button>
          `
            )
            .join("")}
          ${
            traps.length === 0
              ? '<div class="ov3-empty"><i class="fas fa-fish"></i> هنوز تله‌ای برای این واریانت ثبت نشده است.</div>'
              : ""
          }
        </div>
      `,
    };
    pushView(view);
    window._openTrapView = (idx) => openTrapView(traps[idx], parentTitle);
  }

  function openTrapView(trap, parentTitle) {
    const view = {
      type: "trap",
      title: trap.name || "تله",
      trap: trap,
      _moves: trap.moves || [],
      html: `
        <div class="viewer-body">
          <div class="board-wrapper">
            <div id="trapBoard" class="chessboard"></div>
            <div class="control-buttons">
              <button class="btn-sm" onclick="window._first()"><i class="fas fa-fast-backward"></i></button>
              <button class="btn-sm" onclick="window._prev()"><i class="fas fa-step-backward"></i></button>
              <button class="btn-sm primary" id="playPauseBtn" onclick="window._toggle()"><i class="fas fa-play"></i> شروع</button>
              <button class="btn-sm" onclick="window._next()"><i class="fas fa-step-forward"></i></button>
              <button class="btn-sm" onclick="window._last()"><i class="fas fa-fast-forward"></i></button>
              <span class="move-counter" id="moveCounter">0/0</span>
            </div>
          </div>
          <div class="info-wrapper">
            <div class="ov3-hero">
              <div class="ov3-hero-top">
                <h3>${escapeHtml(trap.name || "تله")}</h3>
                <span class="opening-tag" style="background:#fef3c7;color:#b45309;">تله</span>
              </div>
              ${
                (trap.moves || []).length
                  ? '<div class="ov3-moves" dir="ltr">' + escapeHtml((trap.moves || []).join(" ")) + "</div>"
                  : ""
              }
            </div>
            <div class="info-card">
              <h4><i class="fas fa-circle-info" style="color:#b45309;"></i> توضیح تله</h4>
              <p>${escapeHtml(trap.description || "توضیحی ثبت نشده است.")}</p>
            </div>
          </div>
        </div>
      `,
    };
    pushView(view);
  }

  // ============================================
  // 🎛️ رویدادهای جستجو و فیلتر
  // ============================================
  if (searchInput) {
    searchInput.addEventListener("input", renderList);
  }

  if (filterWrap) {
    filterWrap.addEventListener("click", function (e) {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      filterWrap
        .querySelectorAll(".chip")
        .forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      currentFilter = chip.dataset.filter || "all";
      renderList();
    });
  }

  // هم‌گام‌سازی خودکار اگر در تب دیگری گشایشی منتشر/ویرایش شود
  window.addEventListener("storage", function (e) {
    if (e.key === USER_OPENINGS_KEY) renderList();
  });

  // ============================================
  // 🔄 به‌روزرسانی تخته هنگام تغییر تم یا مهره‌ها
  // ============================================
  function refreshCurrentBoard() {
    if (!overlay.classList.contains("open") || viewStack.length === 0) return;
    const current = viewStack[viewStack.length - 1];
    if (["variant", "game", "trap"].indexOf(current.type) === -1) return;
    const boardId = current.type + "Board";
    if (document.getElementById(boardId)) {
      renderBoardDOM(boardId, current._moves || [], currentMoveIndex || 0);
    }
  }

  document.addEventListener("themeChanged", refreshCurrentBoard);
  document.addEventListener("pieceSetChanged", function () {
    piecesLoaded = false;
    loadPiecesLocal().then(refreshCurrentBoard);
  });

  // ============================================
  // 🚀 راه‌اندازی
  // ============================================
  loadPiecesLocal().then(() => {
    loadOpeningsJSON();
    refreshCommunity(); // 🌍 گشایش‌های عمومی همه‌ی کاربران
    console.log("✅ ChessHub Openings loaded successfully");
  });
})();
