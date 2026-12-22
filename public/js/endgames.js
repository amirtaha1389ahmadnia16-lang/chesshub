/* ============================================================
   ♟️ ChessHub — آخربازی‌ها (2.26.0 — بازسازی کامل از صفر)
   دو درس مفهومی مبحث «شاه»: اپوزیسیون + شاهِ فعال
   همهٔ توالی‌های حرکت با chess.js اعتبارسنجی شده‌اند (همه قانونی)
   تختهٔ زندهٔ مرحله‌به‌مرحله + لینک جدا برای هر درس (#e=اندیس)
   ============================================================ */
(function () {
  "use strict";

  /* ═══════════ دادهٔ درس‌ها — فقط مبحث «شاه» ═══════════ */
  const LESSONS = [
    {
      id: "opposition",
      title: "اپوزیسیون شاه‌ها",
      tag: "سنگ‌بنای آخربازی",
      level: "مقدماتی",
      minutes: 5,
      icon: "fa-chess-king",
      accent: "blue",
      desc: "چرا دو شاه هرگز نمی‌توانند از هم رد شوند؟ جوابِ این سؤالِ ساده، کلید تمام آخربازی‌های پیاده است.",
      phases: [
        {
          fen: "8/3k4/8/3K4/8/8/8/8 w - - 0 1",
          caption: "دوئل شاه‌ها — هیچ‌کس از هم رد نمی‌شود",
          steps: [
            {
              moves: ["Ke5", "Ke7"],
              arrows: ["e5e6", "e7e6"],
              marks: ["e6"],
              text: "سفید یک قدم جلو می‌رود؛ سیاه دقیقاً روبرویش می‌ایستد. شاه‌ها اپوزیسیون گرفته‌اند: روبرو، با یک خانه فاصله.",
            },
            {
              moves: ["Kf5", "Kf7"],
              arrows: ["f5f6", "f7f6"],
              marks: ["f6"],
              text: "سفید به راست می‌لغزد؛ سیاه هم. قانون را ببین: هر شاهی که نوبتش برسد، باید یک قدم زمین بدهد.",
            },
            {
              moves: ["Ke5", "Ke7"],
              text: "سفید برگشت؛ سیاه هم برگشت. سیاه هیچ‌وقت اجازه نمی‌دهد فاصلهٔ شاه‌ها بیشتر از یک خانه شود.",
            },
            {
              moves: ["Kd5", "Kd7"],
              text: "یک دور کامل زدیم و به همان نقطهٔ شروع برگشتیم. هیچ‌یک از دو شاه قدرت عبور از کنار دیگری را ندارد.",
            },
          ],
        },
        {
          fen: "8/3k4/8/3K4/4P3/8/8/8 w - - 0 1",
          caption: "یک پیاده اضافه شود — سیاه باز هم با اپوزیسیون نفس می‌کشد",
          steps: [
            {
              moves: ["Ke5", "Ke7"],
              arrows: ["e4e5"],
              marks: ["e6"],
              text: "حالا سفید یک پیاده در e4 دارد. باز هم شاه سیاه روبرو می‌ایستد و نوبتِ زمین‌دادن با سفید است.",
            },
            {
              moves: ["Kf5", "Kf7"],
              text: "پیاده هنوز حرکت نکرده — شاه سفید باید اول جا باز کند و همین یعنی از دست دادن نوبت.",
            },
            {
              moves: ["Kg5", "Kg7"],
              arrows: ["g5g6", "g7g6"],
              marks: ["e6"],
              text: "سفید از سمت دیگر بیرون می‌زند؛ سیاه روی همان ستون، دو خانه بالاتر، آینه می‌شود.",
            },
            {
              moves: ["Kf5", "Kf7"],
              arrows: ["f5f6", "f7f6"],
              marks: ["f6"],
              text: "هر تلاش سفید برای دور زدن، جوابِ آینه‌ای می‌گیرد.",
            },
            {
              moves: ["Ke5", "Ke7"],
              text: "بار دیگر روبرو — پیاده هنوز پاک است و سفید هیچ پیشرفتی نکرده.",
            },
            {
              moves: ["Kd5", "Kd7"],
              text: "دورهٔ کامل؛ بازگشت به آغاز. پیام: مدافع با اپوزیسیون زنده می‌ماند و مساوی می‌کند.",
            },
          ],
        },
      ],
      golden:
        "اپوزیسیون یعنی دو شاه روبرو با یک خانه فاصله — نوبت‌دار باید زمین بدهد. مهاجم وقتی می‌برد که شاهش درست جلوی پیاده باشد؛ مدافع با گرفتن اپوزیسیون نفس می‌کشد.",
    },
    {
      id: "active-king",
      title: "شاهِ فعال",
      tag: "مسابقهٔ شاه‌ها",
      level: "مقدماتی",
      minutes: 4,
      icon: "fa-bolt",
      accent: "amber",
      desc: "در آخربازی، شاه یک مهرهٔ جنگی تمام‌عیار است. شاهی که می‌دود برنده می‌شود؛ شاهی که پشت می‌ماند مساوی.",
      phases: [
        {
          fen: "5k2/8/5K2/4P3/8/8/8/8 w - - 0 1",
          caption: "شاهِ فعال راه ابراده را باز می‌کند",
          steps: [
            {
              moves: ["e6", "Ke8"],
              text: "پیاده می‌تازد؛ شاه سیاه جلوی ابراده می‌ایستد. حالا همه‌چیز به مسابقهٔ شاه‌ها بستگی دارد.",
            },
            {
              moves: ["Kg7", "Kd8"],
              text: "شاه سفید به سمت خانه‌های کلیدی می‌دود — نه پشتِ پیاده، جلوی میدان!",
            },
            {
              moves: ["Kf7", "Kc8"],
              arrows: ["f7e8"],
              marks: ["e8", "f8"],
              text: "شاه سفید روی f7 نشست: هم پیاده را پشت سر دارد، هم خانهٔ ابراده (e8) را پوشش می‌دهد. سیاه باید کج شود.",
            },
            {
              moves: ["e7", "Kd7"],
              arrows: ["e7e8"],
              marks: ["e8"],
              text: "حالا پیاده حرکت می‌کند — چون شاه سفید خانهٔ ابراده را قبلاً فتح کرده، سیاه نمی‌تواند بگیرد.",
            },
            {
              moves: ["e8=Q+", "Kd6"],
              text: "وزنِ تازه — بازی تمام. این تفاوتِ شاهِ فعال با شاهِ منفصل است.",
            },
          ],
        },
        {
          fen: "5k2/8/5K2/4P3/8/8/8/8 w - - 0 1",
          caption: "اگر شاه پشت بماند — همان پوزیسیون، تساوی",
          steps: [
            {
              moves: ["Kg6", "Ke7"],
              arrows: ["e5e6"],
              marks: ["e6"],
              text: "شاه سفید فقط از مسیر خودش کج شد؛ سیاه فوری اپوزیسیون می‌گیرد و در جلوی پیاده می‌ایستد.",
            },
            {
              moves: ["e6", "Kxe6"],
              arrows: ["g6f6"],
              marks: ["e6"],
              text: "پیادهٔ جلودیده بی‌پشتیبان است؛ شاه سیاه می‌بلعدش. مساوی!",
            },
          ],
        },
      ],
      golden:
        "در آخربازیِ پیاده، شاهِ فعال یعنی برد و شاهِ منفصل یعنی تساوی. شاه را به جلو بفرست — به خانه‌های کلیدیِ جلوی پیاده — نه پشتِ آن.",
    },
  ];

  /* ═══════════ ابزارها ═══════════ */
  function fa(n) {
    return String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
  }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[c]);
  }

  const { pieceCodes, getCurrentPieceSet, getBoardColors } =
    window.ChessUtilsBound || {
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
      getBoardColors: function () {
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

  /* ═══════════ عناصر ═══════════ */
  const overlay = document.getElementById("mainOverlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayContent = document.getElementById("overlayContent");
  const backBtn = document.getElementById("backBtn");
  const listEl = document.getElementById("egList");

  /* ═══════════ آمار سربرگ ═══════════ */
  const statTotalEl = document.getElementById("statTotal");
  const statTopicsEl = document.getElementById("statTopics");
  if (statTotalEl) statTotalEl.textContent = fa(LESSONS.length);
  if (statTopicsEl) statTopicsEl.textContent = fa(1);

  /* ═══════════ کارت‌های درس ═══════════ */
  function totalSteps(l) {
    return l.phases.reduce((a, p) => a + p.steps.length, 0);
  }

  function renderList() {
    listEl.innerHTML = LESSONS.map(
      (l, i) => `
      <button class="eg-card" data-accent="${l.accent}" data-idx="${i}" type="button">
        <div class="eg-thumb">
          <span class="eg-thumb-ring"></span>
          <i class="fas ${l.icon}"></i>
          <span class="eg-level">${escapeHtml(l.level)}</span>
        </div>
        <div class="eg-body">
          <div class="eg-tag">${escapeHtml(l.tag)}</div>
          <h3>${escapeHtml(l.title)}</h3>
          <p>${escapeHtml(l.desc)}</p>
          <div class="eg-meta">
            <span><i class="fas fa-list-check"></i> ${fa(totalSteps(l))} مرحله</span>
            <span><i class="fas fa-clock"></i> ${fa(l.minutes)} دقیقه</span>
            <span><i class="fas fa-layer-group"></i> ${fa(l.phases.length)} فاز</span>
          </div>
          <div class="eg-cta">شروع یادگیری <i class="fas fa-angle-left"></i></div>
        </div>
      </button>`
    ).join("");
    listEl.querySelectorAll(".eg-card").forEach((card) => {
      card.addEventListener("click", () => openLesson(Number(card.dataset.idx)));
    });
  }

  /* ═══════════ نماها — لینک جدا + Back مرورگر ═══════════ */
  let viewStack = [];
  let hashDepth = 0;

  function clearHash() {
    try {
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {}
  }
  function syncHash() {
    try {
      const cur = viewStack[viewStack.length - 1];
      if (cur && cur._hash) history.replaceState(null, "", cur._hash);
    } catch (e) {}
  }

  function openLesson(idx) {
    const l = LESSONS[idx];
    if (!l) return;
    openLessonView(l, "#e=" + idx);
  }

  /* قلاب عمومی — سازندهٔ آخربازی هم با همین درسِ کاربران را باز می‌کند */
  function openLessonView(l, hash) {
    const total = totalSteps(l);
    const view = {
      type: "lesson",
      lesson: l,
      step: 0,
      _hash: hash,
      html: `
        <div class="egv">
          <div class="egv-hero" data-accent="${l.accent}">
            <div class="egv-hero-top">
              <span class="egv-hero-ico"><i class="fas ${l.icon}"></i></span>
              <div>
                <h3>${escapeHtml(l.title)}</h3>
                <div class="egv-hero-meta">
                  <span class="egv-chip">${escapeHtml(l.level)}</span>
                  <span class="egv-chip ghost">${fa(total)} مرحله · ${fa(l.minutes)} دقیقه</span>
                </div>
              </div>
            </div>
          </div>
          <div class="egv-grid">
            <div class="egv-boardcol">
              <div id="egBoard" class="chessboard"></div>
              <div class="egv-steps">
                <button class="btn-sm" id="egPrev" type="button"><i class="fas fa-chevron-right"></i> قبلی</button>
                <div class="egv-dots" id="egDots"></div>
                <button class="btn-sm primary" id="egNext" type="button">بعدی <i class="fas fa-chevron-left"></i></button>
              </div>
              <div class="egv-counter" id="egCounter"></div>
            </div>
            <div class="egv-info">
              <div class="egv-phase" id="egPhase"></div>
              <div class="egv-narration" id="egNarration"></div>
              <div class="egv-golden" id="egGolden" hidden>
                <h4><i class="fas fa-star"></i> نکتهٔ طلایی</h4>
                <p id="egGoldenText"></p>
                <button class="btn-sm" id="egRestart" type="button"><i class="fas fa-rotate-left"></i> شروع دوباره</button>
              </div>
            </div>
          </div>
        </div>`,
    };
    viewStack.push(view);
    try {
      history.pushState({ eg: 1 }, "", view._hash);
      hashDepth++;
    } catch (e) {}
    renderCurrentView();
    overlay.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  /* فهرست تخت مراحل: [{phaseIdx, caption, moves, text}] */
  function flatSteps(l) {
    const out = [];
    l.phases.forEach((p, pi) => {
      p.steps.forEach((s, si) => {
        out.push({
          phaseIdx: pi,
          caption: p.caption,
          moves: s.moves,
          text: s.text,
          arrows: s.arrows || [],
          marks: s.marks || [],
          firstOfPhase: si === 0,
        });
      });
    });
    return out;
  }

  function renderCurrentView() {
    const cur = viewStack[viewStack.length - 1];
    if (!cur) return;
    overlayTitle.innerHTML =
      '<i class="fas fa-chess-king"></i> ' + escapeHtml(cur.lesson.title);
    overlayContent.innerHTML = cur.html;
    overlayContent.scrollTop = 0;
    cur.flat = flatSteps(cur.lesson);
    cur.phaseIdx = -1;
    bindStepControls(cur);
    renderStep(cur);
  }

  function renderStep(view) {
    const l = view.lesson;
    const s = view.flat[view.step];
    const phase = l.phases[s.phaseIdx];

    /* هدر فاز — فقط وقتی فاز عوض شد به‌روز می‌شود */
    document.getElementById("egPhase").innerHTML =
      '<span class="egv-phase-chip">فاز ' + fa(s.phaseIdx + 1) + " از " + fa(l.phases.length) +
      ' — <b>' + escapeHtml(phase.caption) + "</b></span>";

    /* روایت */
    const nar = document.getElementById("egNarration");
    nar.innerHTML =
      '<div class="egv-stepnum">مرحلهٔ ' + fa(view.step + 1) + " از " + fa(view.flat.length) +
      "</div><p>" + escapeHtml(s.text) + "</p>";

    /* نکتهٔ طلایی فقط در آخرین مرحله */
    const golden = document.getElementById("egGolden");
    if (view.step === view.flat.length - 1 && l.golden) {
      golden.hidden = false;
      document.getElementById("egGoldenText").textContent = l.golden;
      document.getElementById("egRestart").onclick = function () {
        view.step = 0;
        renderStep(view);
      };
    } else {
      golden.hidden = true;
    }

    /* ناوبری */
    document.getElementById("egPrev").disabled = view.step === 0;
    document.getElementById("egNext").disabled = view.step === view.flat.length - 1;
    document.getElementById("egCounter").textContent =
      "مرحلهٔ " + fa(view.step + 1) + " از " + fa(view.flat.length);

    /* نقطه‌های پیشرفت */
    const dots = document.getElementById("egDots");
    dots.innerHTML = view.flat
      .map(
        (_, i) =>
          '<span class="egv-dot' + (i === view.step ? " on" : "") + (i < view.step ? " done" : "") + '"></span>'
      )
      .join("");

    /* تخته — از FEN فاز + حرکات تجمعی تا همین مرحله */
    renderBoard(phase, s.phaseIdx, view);
  }

  function renderBoard(phase, phaseIdx, view) {
    const container = document.getElementById("egBoard");
    if (!container) return;
    if (view.phaseIdx !== phaseIdx) view.phaseIdx = phaseIdx;
    const game = new Chess();
    game.load(phase.fen);
    /* حرکات تجمعی فاز تا مرحلهٔ فعلی */
    const phaseSteps = view.flat.filter((st) => st.phaseIdx === phaseIdx);
    const upto = view.flat[view.step];
    let stop = false;
    phaseSteps.forEach((st) => {
      if (stop) return;
      for (const m of st.moves) {
        try {
          game.move(m, { sloppy: true });
        } catch (e) {
          stop = true;
          break;
        }
      }
      if (st === upto) stop = true;
    });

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
        sq.className = "square " + (isLight ? "light" : "dark");
        if (piece) {
          const key = (piece.color === "w" ? "w" : "b") + piece.type.toLowerCase();
          const img = document.createElement("img");
          img.src = "images/pieces/" + pieceSet + "/" + pieceCodes[key];
          img.classList.add("piece-img");
          img.draggable = false;
          img.style.pointerEvents = "none";
          sq.appendChild(img);
        }
        container.appendChild(sq);
      }
    }
    container.style.setProperty("--board-light", colors.light);
    container.style.setProperty("--board-dark", colors.dark);
    container.style.position = "relative";

    /* فلش‌ها و دایره‌های آموزشی همین مرحله */
    if (upto && (upto.arrows || upto.marks)) {
      drawAnnotations(container, upto.arrows || [], upto.marks || []);
    }
  }

  /* مرکز خانهٔ شطرنج روی viewBox صدتایی */
  function sqCenter(sq) {
    const file = sq.charCodeAt(0) - 97;
    const rank = parseInt(sq[1], 10);
    const row = 8 - rank;
    return { x: (file + 0.5) * 12.5, y: (row + 0.5) * 12.5 };
  }

  function drawAnnotations(container, arrows, marks) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("class", "eg-annotate");
    /* دایرهٔ لایچزی — حلقهٔ ضخیم سبز */
    for (const sq of marks) {
      if (!/^[a-h][1-8]$/.test(sq)) continue;
      const c = sqCenter(sq);
      const el = document.createElementNS(NS, "circle");
      el.setAttribute("cx", c.x);
      el.setAttribute("cy", c.y);
      el.setAttribute("r", 4.9);
      el.setAttribute("class", "eg-mark");
      svg.appendChild(el);
    }
    /* تیر لایچزی — پالی‌گان چشمه‌دار (پهن در دم، باریک نزدیک سر + سر مثلثی) */
    for (const raw of arrows) {
      const code = String(raw);
      if (!/^[a-h][1-8][a-h][1-8]$/.test(code)) continue;
      const from = sqCenter(code.slice(0, 2));
      const to = sqCenter(code.slice(2, 4));
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;
      const INS = 3.2;      // فاصلهٔ دم از مرکز مبدأ
      const HEAD = 6.0;     // طول سر
      const BW = 3.4;       // عرض بدنه در دم
      const BW_H = 2.2;     // عرض بدنه نزدیک سر
      const HW = 7.0;       // پهنای پایهٔ سر
      const TIP = 0.9;      // عقب‌نشینی نوک
      const base = { x: to.x - ux * HEAD, y: to.y - uy * HEAD };
      const pts = [
        [from.x - ux * INS + (px * BW) / 2, from.y - uy * INS + (py * BW) / 2],
        [from.x - ux * INS - (px * BW) / 2, from.y - uy * INS - (py * BW) / 2],
        [base.x - (px * BW_H) / 2, base.y - (py * BW_H) / 2],
        [base.x - (px * HW) / 2, base.y - (py * HW) / 2],
        [to.x - ux * TIP, to.y - uy * TIP],
        [base.x + (px * HW) / 2, base.y + (py * HW) / 2],
        [base.x + (px * BW_H) / 2, base.y + (py * BW_H) / 2],
      ];
      const poly = document.createElementNS(NS, "polygon");
      poly.setAttribute("points", pts.map((p) => p[0].toFixed(2) + "," + p[1].toFixed(2)).join(" "));
      poly.setAttribute("class", "eg-arrow");
      svg.appendChild(poly);
    }
    container.appendChild(svg);
  }

  function bindStepControls(view) {
    document.getElementById("egPrev").onclick = function () {
      if (view.step > 0) {
        view.step--;
        renderStep(view);
      }
    };
    document.getElementById("egNext").onclick = function () {
      if (view.step < view.flat.length - 1) {
        view.step++;
        renderStep(view);
      }
    };
    /* کیبورد: چپ = بعدی، راست = قبلی (چیدمان راست‌به‌چپ) */
    view._keyHandler = function (e) {
      if (!overlay.classList.contains("open")) return;
      if (e.key === "ArrowLeft") {
        view.step = Math.min(view.step + 1, view.flat.length - 1);
        renderStep(view);
      } else if (e.key === "ArrowRight") {
        view.step = Math.max(view.step - 1, 0);
        renderStep(view);
      }
    };
    document.addEventListener("keydown", view._keyHandler);
  }

  function closeOverlay() {
    viewStack = [];
    overlay.classList.remove("open");
    document.body.style.overflow = "";
    clearHash();
  }

  function popView() {
    if (viewStack.length > 1) {
      viewStack.pop();
      renderCurrentView();
      syncHash();
    } else {
      closeOverlay();
    }
  }

  /* ═══════════ رویدادها ═══════════ */
  backBtn.addEventListener("click", function () {
    const cur = viewStack[viewStack.length - 1];
    if (cur && cur._hash && hashDepth > 0) {
      hashDepth--;
      history.back();
    } else {
      popView();
    }
  });

  window.__endgamesOpenLesson = openLessonView;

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
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") popView();
  });

  /* ═══════════ دیپ‌لینک — لینک جدا برای هر درس ═══════════ */
  function applyDeepLink() {
    try {
      const m = (location.hash || "").match(/^#e=(\d+)$/);
      if (!m) return;
      openLesson(Number(m[1]));
    } catch (e) {}
  }

  /* ═══════════ راه‌اندازی ═══════════ */
  renderList();
  setTimeout(applyDeepLink, 60);
  console.log("✅ ChessHub Endgames loaded — 2 lessons, king topic");
})();
