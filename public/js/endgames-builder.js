/* ============================================================
   ♟️ ChessHub — endgames-builder.js (2.28.0)
   سازندهٔ آخربازی: چیدن پوزیسیون با پالت + ضبط راه‌حل حرکت‌به‌حرکت +
   انتشار با دید عمومی/خصوصی + فهرست «آخربازی‌های کاربران»
   درس ساخته‌شده با همان نمایشگر فلش/دایرهٔ endgames.js باز می‌شود.
   ============================================================ */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const fa = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);
  }

  const { pieceCodes, getCurrentPieceSet } = window.ChessUtilsBound || {
    pieceCodes: {
      wk: "wk.png", wq: "wq.png", wr: "wr.png", wb: "wb.png",
      wn: "wn.png", wp: "wp.png", bk: "bk.png", bq: "bq.png",
      br: "br.png", bb: "bb.png", bn: "bn.png", bp: "bp.png",
    },
    getCurrentPieceSet: function () {
      try {
        const s = JSON.parse(localStorage.getItem("chesshub_settings"));
        return (s && s.pieceSet) || "neo";
      } catch (e) {
        return "neo";
      }
    },
  };

  const PALETTE_ROWS = [
    ["wK", "wQ", "wR", "wB", "wN", "wP"],
    ["bK", "bQ", "bR", "bB", "bN", "bP"],
  ];
  const TRASH = "del";

  /* ═══ وضعیت ═══ */
  let pos = {};            // «e4» → «wK»
  let turn = "w";
  let paletteSel = "wK";   // مهرهٔ فعال پالت
  let game = null;         // chess.js در حالت ضبط
  let recording = false;
  let selected = null;     // خانهٔ انتخاب‌شده برای حرکت
  let legalTargets = [];
  let movesRecord = [];
  let steps = [];          // [{moves, text}]
  let community = [];
  let myUsername = null;

  /* ═══ ابزار پوزیسیون ═══ */
  function countPieces() {
    const c = {};
    for (const p of Object.values(pos)) c[p] = (c[p] || 0) + 1;
    return { wK: c.wK || 0, bK: c.bK || 0, total: Object.keys(pos).length };
  }
  function buildFen() {
    const c = countPieces();
    if (c.wK !== 1 || c.bK !== 1) return null;
    /* پیاده در ردیف اول/آخر مجاز نیست */
    for (const sq of Object.keys(pos)) {
      if (/[wb]P/.test(pos[sq]) && (sq[1] === "1" || sq[1] === "8")) return null;
    }
    const rows = [];
    for (let r = 8; r >= 1; r--) {
      let row = "", empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = pos["abcdefgh"[f] + r];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        row += p[0] === "w" ? p[1].toUpperCase() : p[1].toLowerCase();
      }
      if (empty) row += empty;
      rows.push(row);
    }
    return rows.join("/") + " " + turn + " - - 0 1";
  }
  function positionReady() {
    const c = countPieces();
    return c.wK === 1 && c.bK === 1 && c.total >= 2 && c.total <= 32;
  }

  /* ═══ رندر تختهٔ سازنده ═══ */
  function renderBoard() {
    const box = $("bldBoard");
    if (!box) return;
    box.innerHTML = "";
    box.style.display = "grid";
    box.style.gridTemplateColumns = "repeat(8, 1fr)";
    box.style.aspectRatio = "1 / 1";
    box.style.position = "relative";
    const set = getCurrentPieceSet();
    const ranks = [8, 7, 6, 5, 4, 3, 2, 1];
    const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
    for (const r of ranks) {
      for (const f of files) {
        const sq = f + r;
        const isLight = (files.indexOf(f) + r) % 2 === 0;
        const cell = document.createElement("div");
        cell.className = "square " + (isLight ? "light" : "dark");
        cell.dataset.sq = sq;
        if (selected && sq === selected) cell.classList.add("selected");
        if (legalTargets.some((m) => m.to === sq)) {
          cell.classList.add(legalTargets.some((m) => m.to === sq && m.captured) ? "dot-capture" : "dot");
        }
        const p = pos[sq];
        if (p) {
          const img = document.createElement("img");
          img.src = "images/pieces/" + set + "/" + pieceCodes[p.toLowerCase()];
          img.className = "piece-img";
          img.draggable = false;
          cell.appendChild(img);
        }
        cell.addEventListener("click", () => onSquareClick(sq));
        box.appendChild(cell);
      }
    }
    const colors = getColors();
    box.style.setProperty("--board-light", colors.light);
    box.style.setProperty("--board-dark", colors.dark);
  }
  function getColors() {
    const host = document.body || document.documentElement;
    const cs = getComputedStyle(host);
    return {
      light: cs.getPropertyValue("--board-light").trim() || "#f0d9b5",
      dark: cs.getPropertyValue("--board-dark").trim() || "#b58863",
    };
  }

  /* ═══ کلیک خانه — چیدن یا ضبط ═══ */
  function onSquareClick(sq) {
    if (!recording) {
      /* حالت چیدن */
      if (paletteSel === TRASH) {
        delete pos[sq];
      } else {
        pos[sq] = paletteSel;
      }
      renderBoard();
      renderHint();
      return;
    }
    /* حالت ضبط */
    if (selected) {
      const mv = legalTargets.find((m) => m.to === sq);
      if (mv) {
        try {
          const r = game.move({ from: selected, to: sq, promotion: "q" });
          if (r) movesRecord.push(r.san);
          selected = null;
          legalTargets = [];
          renderMoves();
          renderBoard();
          renderHint();
          return;
        } catch (e) {}
      }
      selected = null;
      legalTargets = [];
      renderBoard();
      return;
    }
    const p = pos[sq];
    if (p && p[0] === game.turn()) {
      selected = sq;
      legalTargets = game.moves({ square: sq, verbose: true });
      renderBoard();
    }
  }

  /* ═══ پالت ═══ */
  function renderPalette() {
    const box = $("bldPalette");
    if (!box) return;
    box.innerHTML = "";
    for (const row of PALETTE_ROWS) {
      const grp = document.createElement("div");
      grp.className = "bld-pal-row";
      for (const pc of row) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "bld-pal-btn" + (paletteSel === pc ? " active" : "");
        b.dataset.pc = pc;
        const img = document.createElement("img");
        img.src = "images/pieces/" + getCurrentPieceSet() + "/" + pieceCodes[pc.toLowerCase()];
        img.alt = "";
        img.draggable = false;
        b.appendChild(img);
        b.addEventListener("click", () => {
          paletteSel = pc;
          renderPalette();
          renderHint();
        });
        grp.appendChild(b);
      }
      box.appendChild(grp);
    }
    const trashRow = document.createElement("div");
    trashRow.className = "bld-pal-row";
    const trash = document.createElement("button");
    trash.type = "button";
    trash.className = "bld-pal-btn trash" + (paletteSel === TRASH ? " active" : "");
    trash.innerHTML = '<i class="fas fa-eraser"></i>';
    trash.title = "پاک‌کردن خانه";
    trash.addEventListener("click", () => {
      paletteSel = TRASH;
      renderPalette();
      renderHint();
    });
    trashRow.appendChild(trash);
    box.appendChild(trashRow);
  }

  function renderHint() {
    const h = $("bldHint");
    if (!h) return;
    const c = countPieces();
    if (recording) {
      const cur = game && game.turn() === "w" ? "سفید" : "سیاه";
      h.innerHTML =
        '<i class="fas fa-circle-dot"></i> در حال ضبط — مهرهٔ ' +
        cur + " را بزن و مقصد را انتخاب کن. تا حالا " + fa(movesRecord.length) + " حرکت.";
      h.classList.add("rec");
    } else {
      h.classList.remove("rec");
      h.innerHTML =
        (c.wK === 1 && c.bK === 1
          ? '<i class="fas fa-circle-check" style="color:#38a169"></i> پوزیسیون آماده است — می‌توانی راه‌حل را ضبط کنی یا منتشر کنی.'
          : '<i class="fas fa-circle-info"></i> هر دو طرف دقیقاً یک شاه لازم دارند — با پالت مهره بچین، با «سطل» پاک کن.') +
        ' <span dir="ltr">' + fa(c.total) + "</span> مهره روی تخته.";
    }
  }

  function renderMoves() {
    const box = $("bldMoves");
    if (!box) return;
    if (!movesRecord.length) {
      box.innerHTML = "";
      return;
    }
    const pairs = [];
    for (let i = 0; i < movesRecord.length; i += 2) {
      pairs.push(fa(i / 2 + 1) + ". " + movesRecord.slice(i, i + 2).join(" – "));
    }
    box.innerHTML =
      '<div class="bld-moves-head"><i class="fas fa-list-ol"></i> حرکات ضبط‌شده</div>' +
      pairs.map((p) => '<span class="bld-move">' + p + "</span>").join("");
  }

  /* ═══ پایان ضبط — ساخت مراحل + یادداشت ═══ */
  function stopRecording() {
    recording = false;
    selected = null;
    legalTargets = [];
    steps = [];
    for (let i = 0; i < movesRecord.length; i += 2) {
      steps.push({ moves: movesRecord.slice(i, i + 2), text: "" });
    }
    renderSteps();
    renderHint();
    const rec = $("bldRec");
    const stop = $("bldStop");
    if (rec) rec.disabled = false;
    if (stop) stop.disabled = true;
  }

  function renderSteps() {
    const box = $("bldSteps");
    if (!box) return;
    if (!steps.length) {
      box.innerHTML =
        steps.length === 0 && movesRecord.length
          ? ""
          : '<div class="bld-steps-empty">اگر راه‌حل ضبط نکنی، آخربازی به‌صورت «پوزیسیون برای تحلیل» منتشر می‌شود.</div>';
      return;
    }
    box.innerHTML =
      '<div class="bld-moves-head"><i class="fas fa-pen-to-square"></i> توضیح هر مرحله (اختیاری)</div>' +
      steps
        .map(
          (s, i) =>
            '<div class="bld-step"><span class="bld-step-n">' + fa(i + 1) + "</span>" +
            '<span class="bld-step-m" dir="ltr">' + s.moves.join(" ") + "</span>" +
            '<input type="text" maxlength="300" data-step="' + i + '" placeholder="توضیح این مرحله…" /></div>'
        )
        .join("");
    box.querySelectorAll("input[data-step]").forEach((inp) => {
      inp.addEventListener("input", function () {
        steps[Number(this.dataset.step)].text = this.value;
      });
    });
  }

  /* ═══ باز/بسته و ریست ═══ */
  function resetBuilder() {
    pos = {};
    turn = "w";
    paletteSel = "wK";
    game = null;
    recording = false;
    selected = null;
    legalTargets = [];
    movesRecord = [];
    steps = [];
    $("bldTitle").value = "";
    $("bldDesc").value = "";
    $("bldLevel").value = "متوسط";
    $("bldVisibility").value = "public";
    $("bldRec").disabled = false;
    $("bldStop").disabled = true;
    $("bldUndo").disabled = true;
    renderPalette();
    renderBoard();
    renderHint();
    renderMoves();
    renderSteps();
    document.querySelectorAll(".bld-turn-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.turn === "w");
    });
  }
  function openBuilder() {
    resetBuilder();
    $("builderOverlay").classList.add("open");
    document.body.style.overflow = "hidden";
  }
  function closeBuilder() {
    $("builderOverlay").classList.remove("open");
    document.body.style.overflow = "";
  }

  /* ═══ انتشار ═══ */
  function toast(msg) {
    const el = document.createElement("div");
    el.className = "bld-toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add("show"), 30);
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 400);
    }, 3200);
  }

  async function doSave() {
    if (!positionReady()) return toast("پوزیسیون کامل نیست — هر طرف دقیقاً یک شاه لازم دارد.");
    const title = $("bldTitle").value.trim();
    if (title.length < 3) return toast("عنوان کوتاه است — حداقل ۳ حرف.");
    const fen = buildFen();
    if (!fen) return toast("پوزیسیون قانونی نیست (شاه‌ها یا پیادهٔ ردیف آخر).");
    const body = {
      action: "publish",
      type: "endgames",
      item: {
        title,
        description: $("bldDesc").value.trim(),
        level: $("bldLevel").value,
        visibility: $("bldVisibility").value,
        fen,
        steps: steps.map((s) => ({ moves: s.moves, text: s.text.trim() })),
      },
    };
    const saveBtn = $("bldSave");
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-pulse"></i> در حال انتشار…';
    try {
      const r = await fetch("/api/community/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) {
        if (window.__openAuthModal) window.__openAuthModal("login");
        toast("برای انتشار اول وارد حساب خود شو.");
        return;
      }
      if (!r.ok || !j.ok) {
        toast((j.error && j.error.message) || "انتشار نشد — دوباره تلاش کن.");
        return;
      }
      toast("آخربازی منتشر شد — از «آخربازی‌های کاربران» قابل بازشدن است. ♟️");
      closeBuilder();
      loadCommunity();
    } catch (e) {
      toast("ارتباط با سرور برقرار نشد.");
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="fas fa-paper-plane"></i> انتشار آخربازی';
    }
  }

  /* ═══ فهرست کاربران ═══ */
  function syntheticLesson(item) {
    const stepsIn = Array.isArray(item.steps) ? item.steps : [];
    const phases = stepsIn.length
      ? [
          {
            fen: item.fen,
            caption: "راه‌حل — قدم‌به‌قدم",
            steps: stepsIn.map((s) => ({
              moves: s.moves || [],
              text: s.text || "ادامهٔ راه‌حل — مرحلهٔ بعد را ببین.",
              arrows: s.arrows || [],
              marks: s.marks || [],
            })),
          },
        ]
      : [
          {
            fen: item.fen,
            caption: "پوزیسیون برای تحلیل",
            steps: [
              {
                moves: [],
                text: item.description || "این پوزیسیون را با خودت مرور کن؛ راه‌حل ضبط نشده است.",
                arrows: [],
                marks: [],
              },
            ],
          },
        ];
    return {
      title: item.title,
      tag: "ساختهٔ " + (item.author || "کاربران"),
      level: item.level || "عمومی",
      minutes: Math.max(1, stepsIn.length),
      icon: "fa-chess-knight",
      accent: "teal",
      desc: item.description || "آخربازی ساختهٔ کاربران ChessHub",
      golden: null,
      phases,
    };
  }

  function renderCommunity() {
    const section = $("egCommunity");
    const list = $("egCommList");
    if (!section || !list) return;
    if (!community.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    const cnt = $("egCommCount");
    if (cnt) cnt.textContent = fa(community.length) + " آخربازی";
    list.innerHTML = community
      .map((item) => {
        const mine = myUsername && item.authorUsername === myUsername;
        return `
        <button class="eg-card" data-accent="teal" data-egid="${esc(item.id)}" type="button">
          <div class="eg-thumb">
            <span class="eg-thumb-ring"></span>
            <i class="fas fa-chess-knight"></i>
            <span class="eg-level">${esc(item.level || "عمومی")}</span>
          </div>
          <div class="eg-body">
            <div class="eg-tag">${item.visibility === "private" ? '<i class="fas fa-lock" style="color:#d69e2e"></i> خصوصی' : '<i class="fas fa-users" style="color:#3182ce"></i> عمومی'} · ${esc(item.author || "")}</div>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.description || "پوزیسیون برای تحلیل")}</p>
            <div class="eg-meta">
              <span><i class="fas fa-list-check"></i> ${fa((item.steps || []).length)} مرحله</span>
              ${mine ? '<span class="eg-del" role="button" tabindex="0" data-del="' + esc(item.id) + '"><i class="fas fa-trash"></i> حذف</span>' : ""}
            </div>
            <div class="eg-cta">بازکردن <i class="fas fa-angle-left"></i></div>
          </div>
        </button>`;
      })
      .join("");
    list.querySelectorAll(".eg-card").forEach((card) => {
      card.addEventListener("click", () => {
        const item = community.find((c) => c.id === card.dataset.egid);
        if (item && window.__endgamesOpenLesson) {
          window.__endgamesOpenLesson(syntheticLesson(item), "#c=" + encodeURIComponent(item.id));
        }
      });
    });
    list.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        btn.disabled = true;
        try {
          const r = await fetch("/api/community/publish", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "delete", type: "endgames", id: btn.dataset.del }),
          });
          if (r.ok) {
            toast("حذف شد.");
            loadCommunity();
          } else {
            toast("حذف نشد.");
            btn.disabled = false;
          }
        } catch (err) {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadCommunity() {
    try {
      const r = await fetch("/api/community/content");
      const j = await r.json().catch(() => ({}));
      community = (j && j.endgames) || [];
      if (community.length && (typeof window.ChessHubHasSession === "function" && window.ChessHubHasSession())) {
        const mine = await fetch("/api/community/mine?type=endgames");
        if (mine.ok) {
          const mj = await mine.json();
          myUsername = (mj.data && mj.data.username) || null;
        }
      }
      renderCommunity();
    } catch (e) {
      community = [];
      renderCommunity();
    }
  }

  /* ═══ گیت ورود + اتصال رویدادها ═══ */
  async function onBuildClick() {
    if (!(typeof window.ChessHubHasSession === "function" && window.ChessHubHasSession())) {
      if (window.__openAuthModal) window.__openAuthModal("login");
      toast("برای ساخت آخربازی اول وارد حساب خود شو.");
      return;
    }
    try {
      const r = await fetch("/api/community/mine?type=endgames");
      if (r.status === 401 || r.status === 403) {
        if (window.__openAuthModal) window.__openAuthModal("login");
        toast("برای ساخت آخربازی اول وارد حساب خود شو.");
        return;
      }
      if (r.ok) {
        const j = await r.json();
        myUsername = (j.data && j.data.username) || myUsername;
      }
    } catch (e) {}
    openBuilder();
  }

  function bind() {
    const buildBtn = $("egBuildBtn");
    if (buildBtn) buildBtn.addEventListener("click", onBuildClick);
    const close = $("bldClose");
    if (close) close.addEventListener("click", closeBuilder);
    const saveBtn = $("bldSave");
    if (saveBtn) saveBtn.addEventListener("click", doSave);
    const clear = $("bldClear");
    if (clear)
      clear.addEventListener("click", () => {
        pos = {};
        game = null;
        movesRecord = [];
        steps = [];
        renderBoard();
        renderHint();
        renderMoves();
        renderSteps();
      });
    document.querySelectorAll(".bld-turn-btn").forEach((b) => {
      b.addEventListener("click", function () {
        document.querySelectorAll(".bld-turn-btn").forEach((x) => x.classList.remove("active"));
        this.classList.add("active");
        turn = this.dataset.turn;
        renderBoard();
      });
    });
    const rec = $("bldRec");
    if (rec)
      rec.addEventListener("click", () => {
        if (recording) return;
        if (!positionReady()) return toast("اول هر دو شاه را بچین.");
        const fen = buildFen();
        if (!fen) return toast("پوزیسیون قانونی نیست — پیاده در ردیف اول/آخر مجاز نیست.");
        if (typeof Chess === "undefined") return toast("موتور شطرنج هنوز لود نشده — صفحه را رفرش کن.");
        game = new Chess();
        if (!game.load(fen)) return toast("پوزیسیون قانونی نیست — کیش عبوری یا چیدمان نامجاز.");
        recording = true;
        movesRecord = [];
        steps = [];
        selected = null;
        legalTargets = [];
        rec.disabled = true;
        $("bldStop").disabled = false;
        $("bldUndo").disabled = false;
        renderBoard();
        renderHint();
        renderMoves();
        renderSteps();
      });
    const stop = $("bldStop");
    if (stop)
      stop.addEventListener("click", () => {
        if (!recording) return;
        stopRecording();
        if (!movesRecord.length) toast("هیچ حرکتی ضبط نشد — پوزیسیون برای تحلیل منتشر می‌شود.");
      });
    const undo = $("bldUndo");
    if (undo)
      undo.addEventListener("click", () => {
        if (!recording || !movesRecord.length) return;
        game.undo();
        movesRecord.pop();
        /* پوزیسیون ویرایشگر را هم هم‌گام کن */
        pos = {};
        game.board().forEach((row, i) =>
          row.forEach((p, j) => {
            if (p) pos["abcdefgh"[j] + (8 - i)] = p.color === "w" ? "w" + p.type.toUpperCase() : "b" + p.type.toUpperCase();
          })
        );
        renderMoves();
        renderBoard();
      });
    loadCommunity();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }
})();
