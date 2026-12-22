/* ============================================================
   ♛ ChessHub — مؤلفه‌ی مشترک تخته شطرنج (ChessBoardUI)
   ------------------------------------------------------------
   همان سیستم تعاملی بی‌باگ «پازل روز / آخربازی» که با Pointer
   Events روی همه‌ی دستگاه‌ها کار می‌کند:
     • یک ژست در هر لحظه (چندلمسی گیرکردن مهره می‌ساخت)
     • pointercancel و blur → پاک‌سازی کامل (مهره‌ی معلق نمی‌ماند)
     • آستانه‌ی 6 پیکسل → تپ ساده هرگز گوست نمی‌سازد
     • pointerId چک می‌شود تا انگشت دوم رویدادهای اول را خراب نکند
     • مودال ترفیع مشترک سایت (ChessUtils.showPromotion)

   استفاده:
     const B = ChessBoardUI.create({
       boardEl:    $("#board"),          // اجباری
       arrowsEl:   svgEl,                // اختیاری — فلش SVG
       getGame:    () => game,           // chess.js فعلی
       canMove:    () => bool,           // آیا کاربر مجاز به حرکت است
       userColor:  () => "w"|"b",
       orientation:() => "w"|"b",        // پیش‌فرض userColor
       onAttempt:  (from,to,promo) => bool,  // حرکت را اعمال کن؛ true=موفق
       autoQueen:  false                 // true = بدون پرسش وزیر
     });
     B.build(); B.render({lastMove:{from,to}});
     B.drawArrows([{from,to,color}]); B.clearArrows();
     B.clearSelection(); B.destroy();
   ============================================================ */
(function () {
  "use strict";

  function create(opts) {
    const boardEl = opts.boardEl;
    if (!boardEl) throw new Error("ChessBoardUI: boardEl الزامی است");
    const arrowsEl = opts.arrowsEl || null;

    // 🔑 گارانتی درگ روی همه دستگاه‌ها (موبایل/ویندوز/تبلت):
    // لمسِ شروع‌شده روی تخته هرگز نباید به اسکرول یا زوم صفحه تبدیل شود —
    // وگرنه مرورگر pointercancel می‌فرستد و کشیدن مهره نصفه قطع می‌شود.
    // این استایل‌ها مستقل از CSS صفحه، مستقیم روی خود تخته اعمال می‌شوند.
    try {
      boardEl.style.touchAction = "none";
      boardEl.style.webkitUserSelect = "none";
      boardEl.style.userSelect = "none";
      boardEl.style.webkitTouchCallout = "none";
      boardEl.style.webkitTapHighlightColor = "transparent";
    } catch (e) {}

    const S = {
      squares: {},        // squareName → div
      press: null,        // ژست فعال
      selected: null,
      lastMove: null,
      flipped: false,
      destroyed: false,
      prevPieces: null,   // نقشهٔ مهره‌ها در رندر قبلی (برای انیمیشن)
      engineArrows: [],   // فلش‌های برنامه (بهترین حرکت انجین و…)
      userArrows: [],     // فلش‌های خودِ کاربر (کشیدن با کلیک راست)
      userCircles: [],    // دایره‌های خودِ کاربر (کلیک راست روی یک خانه)
      arrowDrag: null,    // ژست کشیدن فلش با کلیک راست
    };

    function game() { return opts.getGame ? opts.getGame() : null; }
    function userColor() {
      const g = game();
      const c = opts.userColor ? opts.userColor() : null;
      if (c === "w" || c === "b") return c;
      return g ? g.turn() : "w";
    }
    function orientation() {
      const o = opts.orientation ? opts.orientation() : null;
      if (o === "w" || o === "b") return o;
      return userColor();
    }
    function canMove() { return !!(opts.canMove && opts.canMove()); }

    /* ---------- مهره‌ها ---------- */
    function makePieceEl(color, type) {
      const key = color + type;
      const cached = window.ChessUtils && ChessUtils.getPieceImage
        ? ChessUtils.getPieceImage(key) : null;
      if (cached) {
        const img = document.createElement("img");
        img.src = cached.src;
        img.className = "piece-img";
        img.alt = "";
        img.draggable = false;
        return img;
      }
      const span = document.createElement("span");
      span.className = "piece-glyph " + color;
      span.textContent = (window.ChessUtils && ChessUtils.GLYPHS && ChessUtils.GLYPHS[type]) ||
        (window.ChessHub && ChessHub.ChessUtils && ChessHub.ChessUtils.GLYPHS
          ? ChessHub.ChessUtils.GLYPHS[type] : "?");
      return span;
    }

    /* ---------- مختصات کوچک a-h / 1-8 — لایهٔ ثابت بیرون از خانه‌ها ----------
       رندر مهره‌ها (render) فقط داخل خانه‌ها را پاک می‌کند، پس برچسب‌ها
       هرگز پاک/بازمیس نمی‌شوند (بدون چشمک). فونت هم‌مقیاس با تخته اما
       کوچک: ≈ 11px روی تختهٔ 500px (قبلاً 0.3×عرض‌خانه = 19px بود).
       تخته‌های کوچک‌تر از 240px (پیش‌نمایش‌ها) برچسب نمی‌گیرند. */
    function sizeCoords() {
      if (!S.coordLayer) return;
      const w = boardEl.getBoundingClientRect().width;
      if (!w || w < 240) {
        S.coordLayer.style.display = "none";
        return;
      }
      S.coordLayer.style.display = "";
      S.coordLayer.style.fontSize = Math.max(7, Math.round((w / 8) * 0.17)) + "px";
    }
    function renderCoords() {
      if (!S.coordLayer) return;
      /* خانه‌ها به ترتیب دیداری (ردیف از بالا، ستون از چپ) — با چرخش تخته
         (سیاه‌بالا) خود همین ترتیب عوض می‌شود، پس برچسب‌ها همیشه درست‌اند */
      const sqs = boardEl.querySelectorAll(".square");
      if (sqs.length !== 64) return;
      let html = "";
      for (let i = 0; i < 64; i++) {
        const row = Math.floor(i / 8);
        const col = i % 8;
        if (col !== 0 && row !== 7) continue;
        const sq = sqs[i];
        const cls = sq.classList.contains("dark") ? "coord-light-text" : "coord-dark-text";
        const name = (sq.dataset && sq.dataset.square) || "";
        if (col === 0) {
          html += '<span class="coord-cell" style="top:' + (row * 12.5) + '%;left:0">' +
            '<span class="board-coord coord-rank ' + cls + '">' + (name.slice(1) || String(8 - row)) + "</span></span>";
        }
        if (row === 7) {
          html += '<span class="coord-cell" style="top:auto;bottom:0;left:' + (col * 12.5) + '%">' +
            '<span class="board-coord coord-file ' + cls + '">' + (name[0] || "abcdefgh"[col]) + "</span></span>";
        }
      }
      S.coordLayer.innerHTML = html;
      sizeCoords();
    }

    /* ---------- ساخت / رندر ---------- */
    function build() {
      S.flipped = orientation() === "b";
      boardEl.innerHTML = "";
      S.squares = {};
      S.coordLayer = null;
      S.prevPieces = null; // ساخت تازه — بدون انیمیشن
      S.userCircles = [];
      S.userArrows = [];
      const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
      const ranks = [8, 7, 6, 5, 4, 3, 2, 1];
      const fOrder = S.flipped ? [...files].reverse() : files;
      const rOrder = S.flipped ? [...ranks].reverse() : ranks;
      rOrder.forEach(function (r) {
        fOrder.forEach(function (f) {
          const sq = f + r;
          const isLight = (files.indexOf(f) + r) % 2 === 0;
          const d = document.createElement("div");
          d.className = "square " + (isLight ? "light" : "dark");
          d.dataset.square = sq;
          boardEl.appendChild(d);
          S.squares[sq] = d;
        });
      });
      // لایهٔ مختصات — ثابت روی تخته، خارج از خانه‌ها
      try {
        if (getComputedStyle(boardEl).position === "static") {
          boardEl.style.position = "relative";
        }
        const layer = document.createElement("div");
        layer.className = "coord-layer";
        boardEl.appendChild(layer);
        S.coordLayer = layer;
        renderCoords();
        if (!S.coordRO) {
          S.coordRO = new ResizeObserver(function () { sizeCoords(); });
          S.coordRO.observe(boardEl);
          window.addEventListener("resize", sizeCoords);
        }
      } catch (e) {}
      render({});
    }

    /* ---------- انیمیشن نرم حرکت مهره‌ها (FLIP) ----------
       مهره در خانهٔ مقصد ساخته می‌شود، از مختصات خانهٔ مبدأ با
       transition 240ms (cubic-bezier ease-out) به جایش می‌لغزد.
       برای همهٔ حرکات: معمولی، کیش، قلعه (شاه+رخ)، آن‌پاسان، ارتقا. */
    function animatePieces(prev, now, els) {
      const br = boardEl.getBoundingClientRect();
      const sources = Object.keys(prev).filter(function (sq) {
        return now[sq] !== prev[sq];
      });
      if (sources.length > 4) return; // جابجایی عظیم = انیمیشن لازم نیست
      Object.keys(now).forEach(function (sq) {
        if (prev[sq] === now[sq]) return;
        const key = now[sq];
        let best = null, bestD = Infinity;
        sources.forEach(function (from) {
          if (prev[from] !== key) return;
          const fe = S.squares[from];
          const te = S.squares[sq];
          if (!fe || !te) return;
          const fr = fe.getBoundingClientRect();
          const tr = te.getBoundingClientRect();
          const d = Math.abs(fr.left - tr.left) + Math.abs(fr.top - tr.top);
          if (d < bestD) { bestD = d; best = fe; }
        });
        // ارتقا: پیادهٔ هم‌رنگ از همان مبدأ بلغزد و وزیر/رخ/... بنشیند
        if (!best) {
          const color = key[0];
          const promoFrom = sources.filter(function (from) {
            return prev[from] === color + "p";
          });
          if (promoFrom.length === 1) best = S.squares[promoFrom[0]];
        }
        if (!best) return;
        const el = els[sq];
        if (!el || !el.style) return;
        const sqEl = el.parentNode;
        if (!sqEl || !sqEl.getBoundingClientRect) return;
        const fromR = best.getBoundingClientRect();
        const toR = sqEl.getBoundingClientRect();
        const dx = fromR.left - toR.left;
        const dy = fromR.top - toR.top;
        if (!dx && !dy) return;
        el.classList.add("piece-anim");
        el.style.transition = "none";
        el.style.transform = "translate(" + dx + "px," + dy + "px)";
        void el.offsetWidth; // reflow — نقطهٔ شروع
        el.style.transition = "";
        requestAnimationFrame(function () {
          el.style.transform = "";
          setTimeout(function () {
            el.classList.remove("piece-anim");
            el.style.transform = "";
          }, 320);
        });
      });
    }

    function render(x) {
      x = x || {};
      if (x.lastMove !== undefined) S.lastMove = x.lastMove;
      const g = game();
      if (!g) return;
      alignArrows();
      if (orientation() === "b" !== S.flipped) {
        // جهت عوض شده — بازسازی
        S.flipped = orientation() === "b";
        build();
        return;
      }
      const board = g.board();
      const prev = S.prevPieces;
      const canAnimate =
        x.animate !== false && !!prev && !S.press && !S.destroyed;
      const legal = {};
      if (S.selected && canMove()) {
        g.moves({ square: S.selected, verbose: true }).forEach(function (m) {
          if (!legal[m.to]) legal[m.to] = m.captured ? "capture" : "move";
        });
      }
      const nowMap = {};
      const newEls = {};
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const sq = "abcdefgh"[f] + (8 - r);
          const el = S.squares[sq];
          if (!el) continue;
          const p = board[r][f];
          el.innerHTML = "";
          el.classList.remove(
            "selected", "dot", "dot-capture", "last-move",
            "check", "drag-over", "dragging"
          );
          if (p) {
            const key = p.color + p.type;
            nowMap[sq] = key;
            const pieceEl = makePieceEl(p.color, p.type);
            el.appendChild(pieceEl);
            newEls[sq] = pieceEl;
          }
        }
      }
      // انیمیشن نرم — فقط برای رندرهای عادی (نه درگ/ساخت اولیه)
      if (canAnimate) animatePieces(prev, nowMap, newEls);
      S.prevPieces = nowMap;
      if (S.lastMove) {
        if (S.squares[S.lastMove.from]) S.squares[S.lastMove.from].classList.add("last-move");
        if (S.squares[S.lastMove.to]) S.squares[S.lastMove.to].classList.add("last-move");
      }
      if (S.selected && S.squares[S.selected]) S.squares[S.selected].classList.add("selected");
      Object.keys(legal).forEach(function (sq) {
        if (S.squares[sq]) S.squares[sq].classList.add(legal[sq] === "capture" ? "dot-capture" : "dot");
      });
      if (g.in_check && g.in_check()) {
        const turn = g.turn();
        for (let r = 0; r < 8; r++) {
          for (let f = 0; f < 8; f++) {
            const p = board[r][f];
            if (p && p.type === "k" && p.color === turn) {
              const el = S.squares["abcdefgh"[f] + (8 - r)];
              if (el) el.classList.add("check");
            }
          }
        }
      }
      if (x.selected !== undefined) { /* رندر با انتخاب بیرونی */ }
    }

    /* ---------- فلش‌ها (SVG) ----------
       دو لایه: فلش‌های برنامه (انجین) + فلش‌های کاربر (کلیک راست) */
    function squareToXY(name) {
      let file = name.charCodeAt(0) - 97;
      let rank = parseInt(name[1], 10) - 1;
      if (S.flipped) { file = 7 - file; rank = 7 - rank; }
      return { x: (file + 0.5) * 12.5, y: (7 - rank + 0.5) * 12.5 };
    }
    const CG_BRUSH_HEX = { green: "#15781B", red: "#882020", blue: "#003088", yellow: "#e68f00" };
    function brushColor(br) { return CG_BRUSH_HEX[br] || CG_BRUSH_HEX.green; }
    // همان کلیدهای عجله‌ای: سبز(Alt) / آبی(Shift) / قرمز(Ctrl) / زرد(بدون کلید)
    function modBrush(e) {
      if (e && e.altKey) return "green";
      if (e && e.shiftKey) return "blue";
      if (e && (e.ctrlKey || e.metaKey)) return "red";
      return "yellow";
    }
    function drawOneArrow(a, isUser) {
      // هندسهٔ دقیق فلش لایچس — همان بخش پازل/عجله‌ای (board-ui.js): خط ضخیم
      // 10/64 مربع با linecap گرد و سرِ مثلثی اصل لایچس، نوک روی مرکز مقصد
      const p1 = squareToXY(a.from);
      const p2 = squareToXY(a.to);
      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const color = a.color || (isUser ? CG_BRUSH_HEX.yellow : "rgba(37, 99, 235, 0.85)");
      const w = (10 / 64) * 12.5;
      const x1 = p1.x, y1 = p1.y;
      const x2 = p2.x - (dx / len) * w, y2 = p2.y - (dy / len) * w;
      const markerId = "ah-" + color.replace(/[^a-z0-9]/gi, "");
      if (arrowsEl && !arrowsEl.querySelector("#" + markerId)) {
        const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
        marker.setAttribute("id", markerId);
        marker.setAttribute("orient", "auto");
        marker.setAttribute("overflow", "visible");
        marker.setAttribute("markerWidth", "4");
        marker.setAttribute("markerHeight", "4");
        marker.setAttribute("refX", "2.05");
        marker.setAttribute("refY", "2");
        const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
        head.setAttribute("d", "M0,0 V4 L3,2 Z");
        head.setAttribute("fill", color);
        marker.appendChild(head);
        arrowsEl.appendChild(marker);
      }
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", x1); line.setAttribute("y1", y1);
      line.setAttribute("x2", x2); line.setAttribute("y2", y2);
      line.setAttribute("stroke", color);
      line.setAttribute("stroke-width", w);
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("class", "arrow-line");
      line.setAttribute("marker-end", "url(#" + markerId + ")");
      line.setAttribute("opacity", a.opacity || "0.9");
      arrowsEl.appendChild(line);
    }
    // دایرهٔ دور خانه — همان ابعاد لایچس بخش عجله‌ای (stroke 4/64 مربع، r = 0.5 − stroke/2)
    function drawOneCircle(sq, brush) {
      const c = squareToXY(sq);
      const stroke = (4 / 64) * 12.5;
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", c.x);
      circle.setAttribute("cy", c.y);
      circle.setAttribute("r", (0.5 * 12.5) - stroke / 2);
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", brushColor(brush));
      circle.setAttribute("stroke-width", stroke);
      circle.setAttribute("opacity", "0.9");
      circle.setAttribute("class", "arrow-circle");
      arrowsEl.appendChild(circle);
    }
    // SVG فلش‌ها دقیقاً روی شبکهٔ ۸×۸ بنشیند — نه روی کل قاب (نوار مختصات
    // باعث ۱۱px بازشدن SVG و بیرون‌زدن/جابه‌جایی شکل‌ها می‌شد)
    function alignArrows() {
      if (!arrowsEl || !boardEl) return;
      try {
        const a8 = boardEl.querySelector('.square[data-square="a8"]');
        const h1 = boardEl.querySelector('.square[data-square="h1"]');
        if (!a8 || !h1) return;
        const wrap = arrowsEl.parentElement.getBoundingClientRect();
        const ra = a8.getBoundingClientRect(), rh = h1.getBoundingClientRect();
        const left = Math.min(ra.left, rh.left), top = Math.min(ra.top, rh.top);
        arrowsEl.style.left = (left - wrap.left) + "px";
        arrowsEl.style.top = (top - wrap.top) + "px";
        arrowsEl.style.right = "auto";
        arrowsEl.style.bottom = "auto";
        arrowsEl.style.width = (Math.max(ra.right, rh.right) - left) + "px";
        arrowsEl.style.height = (Math.max(ra.bottom, rh.bottom) - top) + "px";
      } catch (err) {}
    }
    window.addEventListener("resize", function () { alignArrows(); });
    // هم‌ترازی زنده با هر تغییر اندازهٔ تخته (فونت/لای‌اوت/رندر دیرهنگام)
    try { new ResizeObserver(function () { alignArrows(); }).observe(boardEl); } catch (err) {}
    function redrawArrows() {
      if (!arrowsEl) return;
      arrowsEl.innerHTML = '';
      S.engineArrows.forEach(function (a) { drawOneArrow(a, false); });
      alignArrows();
      S.userCircles.forEach(function (c) { drawOneCircle(c.sq, c.brush); });
      S.userArrows.forEach(function (a) { drawOneArrow({ from: a.from, to: a.to, color: brushColor(a.brush) }, true); });
      if (S.arrowDrag && S.arrowDrag.to && S.arrowDrag.to !== S.arrowDrag.from) {
        drawOneArrow({ from: S.arrowDrag.from, to: S.arrowDrag.to, color: brushColor(S.arrowDrag.brush), opacity: "0.6" }, true);
      } else if (S.arrowDrag && S.arrowDrag.to === S.arrowDrag.from) {
        drawOneCircle(S.arrowDrag.from, S.arrowDrag.brush);
      }
    }
    function clearArrows() {
      S.engineArrows = [];
      redrawArrows();
    }
    function drawArrows(arrows) {
      S.engineArrows = (arrows || []).slice();
      redrawArrows();
    }
    function clearUserArrows() {
      S.userArrows = [];
      S.userCircles = [];
      redrawArrows();
    }
    function toggleUserArrow(from, to, brush) {
      const i = S.userArrows.findIndex(function (a) {
        return a.from === from && a.to === to;
      });
      if (i >= 0) S.userArrows.splice(i, 1);
      else S.userArrows.push({ from: from, to: to, brush: brush || "yellow" });
      redrawArrows();
    }

    /* ---------- ترفیع ---------- */
    function needsPromotion(from, to) {
      const g = game();
      if (!g) return false;
      const piece = g.get(from);
      if (!piece || piece.type !== "p") return false;
      if (to[1] !== "8" && to[1] !== "1") return false;
      return g.moves({ square: from, verbose: true }).some(function (m) {
        return m.to === to && m.promotion;
      });
    }

    function attempt(from, to) {
      if (!canMove() || S.destroyed) return;
      const g = game();
      if (!g) return;
      if (from === to) return;
      if (!g.moves({ square: from, verbose: true }).some(function (m) { return m.to === to; })) {
        // غیرمجاز — فقط برگشت بصری
        S.selected = null;
        render({});
        return;
      }
      const promoOpts = g.moves({ square: from, verbose: true }).filter(function (m) {
        return m.to === to && m.promotion;
      });
      const fire = function (letter) {
        const ok = opts.onAttempt(from, to, letter || "q");
        if (ok) {
          S.selected = null;
        } else {
          S.selected = null;
        }
        render({});
      };
      if (promoOpts.length && !opts.autoQueen) {
        const col = g.get(from).color;
        if (window.ChessUtils && ChessUtils.showPromotion) {
          ChessUtils.showPromotion(col, fire);
        } else fire("q");
      } else {
        fire(opts.autoQueen ? "q" : (promoOpts[0] ? promoOpts[0].promotion : "q"));
      }
    }

    /* ---------- تعامل Pointer ---------- */
    function squareAt(x, y) {
      const el = document.elementFromPoint(x, y);
      const sq = el && el.closest ? el.closest(".square") : null;
      return sq && boardEl.contains(sq) && sq.dataset ? sq.dataset.square : null;
    }
    function createGhost(fromSq) {
      const el = S.squares[fromSq];
      if (!el) return null;
      const piece = el.querySelector(".piece-img") || el.querySelector(".piece-glyph");
      if (!piece) return null;
      const rect = el.getBoundingClientRect();
      const ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.style.width = rect.width + "px";
      ghost.style.height = rect.height + "px";
      ghost.style.left = rect.left + rect.width / 2 + "px";
      ghost.style.top = rect.top + rect.height / 2 + "px";
      const clone = piece.cloneNode(true);
      if (clone.classList && clone.classList.contains("piece-glyph")) {
        clone.style.fontSize = getComputedStyle(piece).fontSize;
      }
      ghost.appendChild(clone);
      document.body.appendChild(ghost);
      return ghost;
    }
    function cleanupDrag(p) {
      if (p && p.ghost) { p.ghost.remove(); p.ghost = null; }
      boardEl.querySelectorAll(".dragging, .drag-over").forEach(function (el) {
        el.classList.remove("dragging", "drag-over");
      });
      boardEl.classList.remove("dragging-active");
    }
    function cancelPress() {
      if (S.press) { cleanupDrag(S.press); S.press = null; }
      document.body.style.userSelect = "";
    }

    function onSquareTap(sq) {
      if (!canMove()) return;
      const g = game();
      if (!g) return;
      if (S.selected === sq) {
        S.selected = null;
      } else if (S.selected && g.moves({ square: S.selected, verbose: true }).some(function (m) { return m.to === sq; })) {
        const from = S.selected;
        S.selected = null;
        attempt(from, sq);
        return;
      } else {
        const piece = g.get(sq);
        S.selected = piece && piece.color === userColor() ? sq : null;
      }
      render({});
    }

    function onPointerDown(e) {
      if (S.destroyed) return;
      // 👈 کلیک چپ روی تخته = پاک‌شدن همهٔ فلش/دایره‌های کاربر
      if (e.pointerType === "mouse" && e.button === 0 &&
          (S.userArrows.length || S.userCircles.length)) {
        S.userArrows = [];
        S.userCircles = [];
        redrawArrows();
      }
      // کشیدن فلش با کلیک راست — سبک لایچس/چس‌دات‌کام
      if (e.pointerType === "mouse" && e.button === 2 && arrowsEl) {
        const sqElR = e.target && e.target.closest ? e.target.closest(".square") : null;
        if (!sqElR || !boardEl.contains(sqElR)) return;
        e.preventDefault();
        S.arrowDrag = { from: sqElR.dataset.square, to: null, pointerId: e.pointerId, brush: modBrush(e) };
        return;
      }
      if (S.press) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const sqEl = e.target && e.target.closest ? e.target.closest(".square") : null;
      if (!sqEl || !boardEl.contains(sqEl)) return;
      const sq = sqEl.dataset ? sqEl.dataset.square : null;
      if (!sq) return;

      S.press = {
        pointerId: e.pointerId,
        from: sq,
        startX: e.clientX,
        startY: e.clientY,
        dragging: false,
        consumed: false,
        ghost: null,
        overSq: null,
      };

      // سبک لایچس: تپ روی مقصد مجاز با انتخاب فعال = حرکت فوری
      const g = game();
      if (canMove() && g && S.selected && S.selected !== sq &&
          g.moves({ square: S.selected, verbose: true }).some(function (m) { return m.to === sq; })) {
        S.press.consumed = true;
        const from = S.selected;
        S.selected = null;
        attempt(from, sq);
        return;
      }
      e.preventDefault();
      document.body.style.userSelect = "none";
    }

    function onPointerMove(e) {
      // پیش‌نمایش زندهٔ فلش در حال کشیدن
      if (S.arrowDrag) {
        if (e.pointerId !== S.arrowDrag.pointerId) return;
        S.arrowDrag.to = squareAt(e.clientX, e.clientY);
        redrawArrows();
        return;
      }
      const p = S.press;
      if (!p || e.pointerId !== p.pointerId || p.consumed || S.destroyed) return;
      const dx = e.clientX - p.startX;
      const dy = e.clientY - p.startY;
      if (!p.dragging) {
        if (dx * dx + dy * dy < 36) return; // آستانه 6 پیکسل
        const g = game();
        const piece = g && g.get(p.from);
        if (!piece || !canMove() || piece.color !== userColor()) return;
        p.dragging = true;
        S.selected = p.from;
        render({});
        const srcEl = S.squares[p.from];
        if (srcEl) srcEl.classList.add("dragging");
        boardEl.classList.add("dragging-active");
        p.ghost = createGhost(p.from);
      }
      e.preventDefault();
      if (p.ghost) {
        p.ghost.style.left = e.clientX + "px";
        p.ghost.style.top = e.clientY + "px";
        const over = squareAt(e.clientX, e.clientY);
        if (over !== p.overSq) {
          if (p.overSq && S.squares[p.overSq]) S.squares[p.overSq].classList.remove("drag-over");
          p.overSq = over;
          const g = game();
          if (over && S.squares[over] && g &&
              g.moves({ square: p.from, verbose: true }).some(function (m) { return m.to === over; })) {
            S.squares[over].classList.add("drag-over");
          }
        }
      }
    }

    function onPointerUp(e) {
      // پایان کشیدن فلش — کلیک راست روی همان خانه = پاک‌کردن فلش‌های کاربر
      if (S.arrowDrag) {
        if (e.pointerId !== undefined && e.pointerId !== S.arrowDrag.pointerId) return;
        const drag = S.arrowDrag;
        S.arrowDrag = null;
        const to = squareAt(e.clientX, e.clientY) || drag.to;
        if (to && to === drag.from) {
          // کلیک راست روی همان خانه = روشن/خاموش کردن دایره (با همان رنگ)
          const i = S.userCircles.findIndex(function (c) { return c.sq === drag.from; });
          if (i >= 0) S.userCircles.splice(i, 1);
          else S.userCircles.push({ sq: drag.from, brush: drag.brush });
        } else if (to) {
          toggleUserArrow(drag.from, to, drag.brush);
          if (opts.onArrow) {
            try { opts.onArrow(drag.from, to); } catch (err) {}
          }
        }
        redrawArrows();
        return;
      }
      const p = S.press;
      if (!p || e.pointerId !== p.pointerId || S.destroyed) return;
      S.press = null;
      document.body.style.userSelect = "";
      if (p.consumed) { cleanupDrag(p); return; }
      if (p.dragging) {
        const from = p.from;
        const to = squareAt(e.clientX, e.clientY);
        cleanupDrag(p);
        if (to && to !== from) {
          attempt(from, to);
        } else {
          render({});
        }
        return;
      }
      onSquareTap(p.from);
    }

    function onPointerCancel(e) {
      if (S.arrowDrag && (!e || e.pointerId === undefined || e.pointerId === S.arrowDrag.pointerId)) {
        S.arrowDrag = null;
        redrawArrows();
        return;
      }
      const p = S.press;
      if (!p) return;
      if (e && e.pointerId !== undefined && e.pointerId !== p.pointerId) return;
      S.press = null;
      document.body.style.userSelect = "";
      cleanupDrag(p);
      render({});
    }

    if (window.PointerEvent) {
      boardEl.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("pointermove", onPointerMove, { passive: false });
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerCancel);
      window.addEventListener("blur", function () { onPointerCancel(); });
    } else {
      boardEl.addEventListener("click", function (e) {
        const sqEl = e.target && e.target.closest ? e.target.closest(".square") : null;
        if (sqEl && sqEl.dataset.square) onSquareTap(sqEl.dataset.square);
      });
    }
    boardEl.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    redrawArrows();

    return {
      build: build,
      render: render,
      redraw: function () { build(); },
      setOrientation: function () { build(); },
      clearSelection: function () { S.selected = null; render({}); },
      select: function (sq) { S.selected = sq; render({}); },
      drawArrows: drawArrows,
      clearArrows: clearArrows,
      clearUserArrows: clearUserArrows,
      setSelectedExternal: function (sq) { S.selected = sq; },
      destroy: function () {
        S.destroyed = true;
        cancelPress();
        S.arrowDrag = null;
      },
    };
  }

  window.ChessBoardUI = { create: create };
})();
