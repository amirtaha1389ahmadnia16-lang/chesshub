/* ============================================================
   ♛ ChessHub 2.0 — بازی با ربات (کاتالوگ نسخهٔ اول: 10 ربات)
   ------------------------------------------------------------
   • تخته/درگ/پروموشن: ماژول مشترک ChessBoardUI
   • انجین: ماژول مشترک ChessEngine (Stockfish محلی)
   • ربات‌ها: BotBrain — کاتالوگ 10 رباتِ 3 دسته با پروفایل موتور مستقل
   • چیدمان: تخته چپ + پنل انتخاب/بازی راست (RTL-safe، تبلت/موبایل تک‌ستونه)
   • Play بدون بازکردن Options → بی‌زمان + سفید (پیش‌فرض)
   • Hint / Undo (برگرداندن نوبت کامل + ساعت‌ها) / انصراف با تأیید
   • پایان بازی: بازی جدید / تحلیل (انتقال کل PGN) / اشتراک (Share/کپی/دانلود)
   ============================================================ */
(function () {
  "use strict";

  // ===== اعمال تم ذخیره‌شده =====
  (function applySavedTheme() {
    try {
      const s = JSON.parse(localStorage.getItem("chesshub_settings"));
      if (s && s.theme) document.body.classList.add("theme-" + s.theme);
    } catch (e) {}
  })();

  const FA = "۰۱۲۳۴۵۶۷۸۹";
  // استاندارد اعداد سایت: همیشه ارقام انگلیسی (0-9)
  function fa(n) { return String(n); }
  function $(id) { return document.getElementById(id); }

  // ===== وضعیت =====
  let game = new Chess();
  let board = null;
  let userColor = "w";
  let selectedBot = null;
  let selectedColorChoice = "white";
  let selectedTime = "0"; // "mm+inc" | "0" = بدون زمان
  let userTime = 0, botTime = 0;
  let timerInterval = null;
  let isActive = false;
  let gameStarted = false;
  let gameStartedAt = 0; // v6.6 — شروع زمان بازی برای مدت‌زمان تاریخچه
  let gameEnded = false;
  let botThinking = false;
  let uciMoves = [];
  let lastMove = null;
  let lastResult = "*";
  let clockSnapshots = []; // بعد از هر نیم‌حرکت: {u, b} — برای Undo دقیق
  let engineFailNotified = false;
  let userInfo = { name: "مهمان", avatar: null, country: "IR" };
  // ===== حالت مرور PGN — بعد از پایان بازی، کلیک روی هر حرکت = همان موقعیت
  let reviewPly = null;      // null = موقعیت زنده/نهایی؛ n = نمایش n نیم‌حرکت اول
  let reviewGame = new Chess();
  let reviewLastMove = null;

  const boardEl = $("chessboard");

  // ===== ابزار ساعت =====
  function parseTime(t) {
    if (t === "0") return { base: Infinity, inc: 0, label: "بدون زمان" };
    const parts = t.split("+");
    return { base: parseInt(parts[0], 10) * 60, inc: parseInt(parts[1], 10) || 0, label: parts[0] + "+" + parts[1] };
  }
  function fmtTime(s) {
    if (s === Infinity) return "∞";
    s = Math.max(0, s);
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return m + ":" + String(sec).padStart(2, "0");
  }
  function updateTimers() {
    $("userTimerBox").textContent = fmtTime(userTime);
    $("botTimerBox").textContent = fmtTime(botTime);
    const myTurn = isActive && !gameEnded && game.turn() === userColor;
    $("userTimerBox").classList.toggle("active-timer", myTurn);
    $("botTimerBox").classList.toggle("active-timer", isActive && !gameEnded && !myTurn);
    $("userTimerBox").classList.toggle("low", myTurn && userTime < 10 && userTime !== Infinity);
    $("botTimerBox").classList.toggle("low", !myTurn && botTime < 10 && botTime !== Infinity);
  }
  function startClock() {
    stopClock();
    timerInterval = setInterval(function () {
      if (!isActive || gameEnded) return;
      // ⏸ خارج از صفحه (تب مخفی/صفحهٔ دیگر) ساعت نمی‌دود — تایم ثابت می‌ماند
      if (document.hidden) return;
      if (game.turn() === userColor) {
        if (userTime !== Infinity) userTime = Math.max(0, userTime - 0.1);
        if (userTime <= 0) return endGame("timeout", "user");
      } else {
        if (botTime !== Infinity) botTime = Math.max(0, botTime - 0.1);
        if (botTime <= 0) return endGame("timeout", "bot");
      }
      updateTimers();
    }, 100);
  }
  function stopClock() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  }

  // ===== رندر تخته =====
  function buildBoard() {
    board = ChessBoardUI.create({
      boardEl: boardEl,
      arrowsEl: $("engineArrows"), // لایهٔ فلش راهنمایی/کاربر
      getGame: function () {
        // در حالت مرور، تخته از موقعیت بازپخش‌شده رندر می‌شود (بدون تعامل)
        return reviewPly !== null ? reviewGame : game;
      },
      canMove: function () { return isActive && !gameEnded && !botThinking && game.turn() === userColor; },
      userColor: function () { return userColor; },
      orientation: function () { return userColor === "b" ? "b" : "w"; },
      onAttempt: handleUserMove,
    });
    board.build();
  }
  function refresh() {
    if (board) board.render({ lastMove: reviewPly !== null ? reviewLastMove : lastMove });
  }
  // ورود/خروج از حالت مرور — ply تعداد نیم‌حرکت‌های نمایش‌داده‌شده
  function setReview(ply) {
    if (ply !== null && (ply < 0 || ply > uciMoves.length)) return;
    reviewPly = ply;
    if (ply !== null) {
      reviewGame = new Chess();
      const hist = game.history({ verbose: true });
      for (let i = 0; i < ply; i++) {
        const applied = reviewGame.move({ from: hist[i].from, to: hist[i].to, promotion: hist[i].promotion || "q" });
        if (i === ply - 1 && applied) reviewLastMove = { from: applied.from, to: applied.to };
      }
    }
    clearHintArrow();
    refresh();
    updateHistory();
  }
  // ===== ناوبری حرکات با کیبورد — مثل پازل روزانه/عجله‌ای =====
  // ← حرکت قبل   → حرکت بعد   ↑/Home اولین موقعیت   ↓/End موقعیت نهایی
  document.addEventListener("keydown", function (e) {
    // Escape → پاک‌کردن فلش‌ها و دایره‌های خود کاربر (مثل پازل/عجله‌ای)
    if (e.key === "Escape" && board) {
      board.clearUserArrows();
      clearHintArrow();
      return;
    }
    if (!uciMoves.length) return; // حین بازی هم می‌شود عقب/جلو رفت
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || (e.target && e.target.isContentEditable)) return;
    if ($("resultOverlay").classList.contains("open")) return;
    if ($("optionsAnchor").classList.contains("open")) return;
    const total = uciMoves.length;
    const cur = reviewPly === null ? total : reviewPly;
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        setReview(Math.max(0, cur - 1));
        break;
      case "ArrowRight":
        e.preventDefault();
        setReview(cur >= total ? null : cur + 1);
        break;
      case "ArrowUp":
      case "Home":
        e.preventDefault();
        setReview(0);
        break;
      case "ArrowDown":
      case "End":
        e.preventDefault();
        setReview(null);
        break;
    }
  });
  function clearHintArrow() {
    if (board && board.clearArrows) board.clearArrows();
  }

  // ===== حرکت کاربر =====
  function handleUserMove(from, to, promo) {
    if (reviewPly !== null) setReview(null); // از مرور به موقعیت زنده برگرد
    if (!isActive || gameEnded || botThinking || game.turn() !== userColor) return false;
    const mv = game.move({ from: from, to: to, promotion: promo || "q" });
    if (!mv) return false;
    clearHintArrow();
    uciMoves.push(from + to + (mv.promotion || ""));
    lastMove = { from: mv.from, to: mv.to };
    saveActiveGame();
    const tc = parseTime(selectedTime);
    if (tc.inc && userTime !== Infinity) userTime += tc.inc;
    clockSnapshots.push({ u: userTime, b: botTime });
    // 🎵 صدای درست: کیش > گرفتن مهره > حرکت عادی
    if (window.ChessHub) {
      ChessHub.Sound.play(game.in_check() ? "check" : mv.captured ? "capture" : "move");
    }
    refresh();
    updateHistory();
    updateUndoBtn();
    updateTimers();
    speak("move");

    if (checkGameEnd()) return true;
    // نوبت ربات — تأخیر طبیعی کوتاه
    setTimeout(botTurn, 250);
    return true;
  }

  // ===== نوبت ربات =====
  async function botTurn() {
    if (!isActive || gameEnded || game.game_over()) return;
    botThinking = true;
    $("thinkingBadge").classList.add("show");
    updateUndoBtn();
    speak("think");
    const fen = game.fen();
    const mv = await BotBrain.getMove(fen, selectedBot, game);
    botThinking = false;
    $("thinkingBadge").classList.remove("show");
    updateUndoBtn();
    if (!isActive || gameEnded) return;
    if (!BotBrain.lastEngineOk && !engineFailNotified && mv) {
      engineFailNotified = true;
      toast("⚠️ انجین در دسترس نبود — ربات موقتاً حرکتی ساده می‌زند");
    }
    if (!mv) return endIfOver();
    let botCaptured = false;
    const applied = game.move({ from: mv.from, to: mv.to, promotion: mv.promotion || "q" });
    if (!applied) {
      // حرکت نامعتبر از انجین؟ هرگز — فالبک قانونی و ثبت همان
      const legal = game.moves({ verbose: true });
      if (!legal.length) return endIfOver();
      const fb = legal[Math.floor(Math.random() * legal.length)];
      game.move({ from: fb.from, to: fb.to, promotion: fb.promotion || "q" });
      uciMoves.push(fb.from + fb.to + (fb.promotion || ""));
      lastMove = { from: fb.from, to: fb.to };
      botCaptured = !!fb.captured;
    } else {
      uciMoves.push(mv.from + mv.to + (mv.promotion || ""));
      lastMove = { from: applied.from, to: applied.to };
      botCaptured = !!applied.captured;
      if (applied.captured) speak("capture");
      else if (applied.san.indexOf("+") >= 0) speak("check");
    }
    const tc = parseTime(selectedTime);
    if (tc.inc && botTime !== Infinity) botTime += tc.inc;
    clockSnapshots.push({ u: userTime, b: botTime });
    refresh();
    if (window.ChessHub) {
      ChessHub.Sound.play(game.in_check() ? "check" : botCaptured ? "capture" : "move");
    }
    updateHistory();
    updateUndoBtn();
    if (!checkGameEnd()) updateTimers();
  }

  // چت/گفتار بات حذف شد — شخصیت بات فقط در پنجرهٔ نتیجه زندگی می‌کند
  function speak() {}

  // ===== پایان بازی =====
  function endIfOver() {
    if (game.game_over()) { checkGameEnd(); return true; }
    return false;
  }
  function checkGameEnd() {
    if (!game.game_over()) return false;
    let reason = "draw";
    if (game.in_checkmate()) reason = "checkmate";
    else if (game.in_stalemate()) reason = "stalemate";
    else if (game.insufficient_material()) reason = "insufficient";
    else if (game.in_threefold_repetition()) reason = "threefold";
    else if (game.in_draw()) reason = "fifty";
    endGame(reason, null);
    return true;
  }
  function endGame(reason, loser) {
    if (gameEnded) return;
    gameEnded = true;
    isActive = false;
    gameStarted = false;
    botThinking = false;
    stopClock();
    clearSavedGame();
    updateTimers();
    updateUndoBtn();
    if (window.ChessEngine) ChessEngine.flush();
    // 🎬 مات → شاهِ مات‌شده با انیمیشن از چپ به راست می‌افتد
    if (reason === "checkmate") {
      const matedColor = game.turn(); // نوبت با مات‌شده است
      refresh();
    }

    let userWon = null;
    if (reason === "checkmate") userWon = game.turn() !== userColor;
    if (reason === "timeout") userWon = loser === "bot";
    if (reason === "resign") userWon = false;
    lastResult = userWon === true ? "1-0" : userWon === false ? "0-1" : "1/2-1/2";
    if (userColor === "b" && lastResult !== "1/2-1/2") {
      lastResult = lastResult === "1-0" ? "0-1" : "1-0";
    }

    // جمله‌های پایان بازی — کوتاه، انسانی و به‌یادماندنی؛ نه خشکِ «بردی/باختی»
    let icon = "🤝", title = "آتش‌بسِ شاهانه", sub = "دو شاه به توافق رسیدند؛ هیچ‌کس تاجش را از دست نداد.";
    const oppName = selectedBot.name;
    if (reason === "checkmate") {
      if (userWon) {
        icon = "👑"; title = "پیروزیِ زیبا!";
        sub = "شاهِ " + oppName + " با وقار زمین خورد و صحنه از آنِ تو شد. " + BotBrain.speak(selectedBot, "lose");
      } else {
        icon = "🕰️"; title = "درسِ خوبِ امشب";
        sub = "شاهِ تو تا آخرین نفس ایستاد؛ قصهٔ نیمه‌کاره را دفعهٔ بعد تمام کن. " + BotBrain.speak(selectedBot, "win");
      }
    } else if (reason === "timeout") {
      if (userWon) {
        icon = "⏳"; title = "زنِ زمان!";
        sub = "ساعتِ " + oppName + " خاموش شد و افتخارِ امشب از آنِ توست.";
      } else {
        icon = "⏳"; title = "مسابقهٔ عقربه‌ها";
        sub = "این‌بار عقربه‌ها به نفع " + oppName + " چرخیدند — با نفسِ بیشتری برگرد.";
      }
    } else if (reason === "resign") {
      icon = "🕊️"; title = "گذشتنِ هوشمندانه";
      sub = "گاهی عاقلانه‌ترین حرکت، پرچمِ سفید است؛ منتظر انتقامِ شیرینِ تو هستیم. " + BotBrain.speak(selectedBot, "win");
    } else if (reason === "stalemate") {
      icon = "🤝"; title = "پاتِ شاهانه";
      sub = "شاهِ حریف راهی برای رفتن نداشت و کیش هم نبود — بازی با افتخار برابر شد.";
    } else if (reason === "insufficient") {
      icon = "⚖️"; title = "تساویِ کم‌مهره";
      sub = "مهره‌ها تمام شدند و دو شاه تنها ماندند؛ کسی برنده‌ای نداشت.";
    } else if (reason === "threefold") {
      icon = "🔁"; title = "تساویِ تکرار";
      sub = "سه‌بار همان مسیر را رفتید؛ حالا از این دو شاه فقط دوستی به یادگار مانده.";
    } else if (reason === "fifty") {
      icon = "📜"; title = "تساویِ قانونی";
      sub = "۵۰ حرکت بدون نتیجه؛ پایداریِ دو طرف ستودنی بود.";
    }
    if (window.ChessHub) ChessHub.Sound.play(userWon === true ? "win" : userWon === false ? "lose" : null);

    $("resultIcon").textContent = icon;
    $("resultTitle").textContent = title;
    $("resultSub").textContent = sub;
    $("resultMoves").textContent = fa(Math.ceil(uciMoves.length / 2));
    $("resultUserTime").textContent = fmtTime(userTime);
    $("resultBotTime").textContent = fmtTime(botTime);
    // 🎬 بعد از مات: اول شاه داخل خانه می‌افتد، بعد پنل نتیجه می‌آید
    const openResult = () => $("resultOverlay").classList.add("open");
    if (reason === "checkmate") setTimeout(openResult, 1200);
    else openResult();

    // 🗂 v6.6 — ذخیرهٔ بازی روی سرور (فایل bot-games.json) + تازه‌سازی تاریخچه
    saveBotGame(reason);
  }

  // ===== v6.6 — بخش «تاریخچه»: ذخیره‌سازی و نمایش بازی‌های کاربر با بات‌ها =====
  function guestId() {
    let id = null;
    try {
      id = localStorage.getItem("chesshub_guest_id");
      if (!id) {
        id = "g" + Date.now().toString(16) + "-" + Math.random().toString(16).slice(2, 10);
        localStorage.setItem("chesshub_guest_id", id);
      }
    } catch (e) { id = ""; }
    return id;
  }
  function saveBotGame(reason) {
    if (!uciMoves.length || !selectedBot || !lastResult || lastResult === "*") return;
    const user = window.ChessHubAuth && ChessHubAuth.current ? ChessHubAuth.current() : null;
    const rec = {
      botId: selectedBot.id,
      botName: selectedBot.name,
      userColor: userColor,
      result: lastResult,
      reason: reason,
      moves: uciMoves.length,
      pgn: buildPgn(),
      timeControl: selectedTime || "-",
      durationMs: gameStartedAt ? Date.now() - gameStartedAt : 0,
      endedAt: Date.now(),
      uci: uciMoves.slice(-300),
    };
    if (user && user.name) rec.ownerName = user.name;
    else rec.guestId = guestId();
    fetch("/api/bot-games", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(rec),
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.ok) refreshBotHistory();
    }).catch(function () { /* آفلاین — تاریخچه از دستگاه محلی می‌آید */ });
  }
  function resultFa(result, userColor) {
    // نتیجه از دید کاربر
    const userWin = (userColor === "b" ? result === "0-1" : result === "1-0");
    if (result === "1/2-1/2") return { t: "تساوی", cls: "draw" };
    return userWin ? { t: "برد", cls: "win" } : { t: "باخت", cls: "loss" };
  }
  function reasonFa(r) {
    return {
      checkmate: "کیش‌ومات", stalemate: "پات", insufficient: "مهرهٔ ناکافی",
      threefold: "تکرار سه‌باره", fifty: "قانون ۵۰ حرکت", timeout: "تمام‌شدن وقت",
      resign: "انصراف", abandon: "رهاشده",
    }[r] || r;
  }
  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleDateString("fa-IR", { month: "long", day: "numeric" }) +
        " — " + new Date(ts).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }
  function refreshBotHistory() {
    const box = $("botHistoryList");
    if (!box) return;
    const user = window.ChessHubAuth && ChessHubAuth.current ? ChessHubAuth.current() : null;
    const qs = user && user.name ? "" : "?guest=" + encodeURIComponent(guestId());
    fetch("/api/bot-games" + qs + (qs ? "&" : "?") + "limit=20", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        const games = j && j.ok ? j.data.games : null;
        if (!games) return;
        if (!games.length) {
          box.innerHTML = '<div class="bh-empty"><i class="fas fa-chess-pawn"></i> هنوز بازی‌ای ثبت نشده — اولین بازی‌ات را با یک بات شروع کن!</div>';
          return;
        }
        /* 🔧 v6.7 — ردیف‌ها دقیقاً به سبک تاریخچهٔ بازی آنلاین (.ol-row) */
        box.innerHTML = games.map(function (g) {
          const res = resultFa(g.result, g.userColor);
          const avatar = "/assets/bots/" + g.botId + ".png?v=66";
          const tc = (!g.timeControl || g.timeControl === "0" || g.timeControl === "-") ? "بدون وقت" : g.timeControl;
          const pgnAttr = g.pgn ? g.pgn.replace(/"/g, "&quot;").replace(/\n/g, "\\n") : "";
          const uciAttr = (g.uci && g.uci.length) ? JSON.stringify(g.uci).replace(/"/g, "&quot;") : "";
          return '<div class="bh-row">' +
            '<span class="bh-av"><img src="' + avatar + '" alt="" onerror="this.style.visibility=\'hidden\'" /></span>' +
            '<div class="bh-main">' +
              '<div class="bh-title"><b>' + g.botName + '</b> <span dir="ltr">' + (g.result === "1/2-1/2" ? "½" : g.result.replace("-", "–")) + '</span></div>' +
              '<div class="bh-sub">' + reasonFa(g.reason) + ' · ' + g.moves + ' حرکت · ' + tc + ' · ' + fmtDate(g.endedAt) + '</div>' +
            '</div>' +
            '<div class="bh-side">' +
              '<span class="bh-res bh-' + res.cls + '">' + res.t + '</span>' +
              (uciAttr ? '<button type="button" class="bh-act bh-review" data-uci="' + uciAttr + '" data-bot="' + g.botName + '" data-color="' + g.userColor + '" data-result="' + g.result + '" title="مرور بازی"><i class="fas fa-chess-knight"></i></button>' : "") +
              (pgnAttr ? '<button type="button" class="bh-act bh-pgn" data-pgn="' + pgnAttr + '" title="دانلود PGN"><i class="fas fa-download"></i></button>' : "") +
            '</div>' +
          '</div>';
        }).join("");
      })
      .catch(function () {
        box.innerHTML = '<div class="bh-empty">تاریخچه الان در دسترس نیست — بعداً دوباره نگاه کن.</div>';
      });
  }
  // کلیک روی دکمه‌های تاریخچه — مرور بازی و دانلود PGN
  document.addEventListener("click", function (e) {
    const pgnBtn = e.target && e.target.closest && e.target.closest(".bh-pgn");
    if (pgnBtn) {
      const pgn = pgnBtn.getAttribute("data-pgn").replace(/\\n/g, "\n");
      const blob = new Blob([pgn], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "chesshub-bot-game.pgn";
      a.click();
      URL.revokeObjectURL(a.href);
      return;
    }
    const revBtn = e.target && e.target.closest && e.target.closest(".bh-review");
    if (revBtn && window.GameReview) {
      let uci = [];
      try { uci = JSON.parse(revBtn.getAttribute("data-uci")); } catch (e2) {}
      if (!uci.length) return;
      window.GameReview.open({
        moves: uci,
        white: revBtn.getAttribute("data-color") === "b" ? revBtn.getAttribute("data-bot") + " (بات)" : "تو",
        black: revBtn.getAttribute("data-color") === "b" ? "تو" : revBtn.getAttribute("data-bot") + " (بات)",
        title: "بازی با بات ChessHub",
        subtitle: "برابر " + revBtn.getAttribute("data-bot"),
        result: revBtn.getAttribute("data-result"),
      });
    }
  });

  // ===== شروع/ریست =====
  function startGame() {
    // پیش‌فرض سند: بدون Options → بی‌زمان + سفید (مقدارهای ذخیره‌شده فقط
    // اگر کاربر خودش Options را باز کرده و تغییر داده اعمال می‌شوند)
    if (selectedColorChoice === "random") userColor = Math.random() < 0.5 ? "w" : "b";
    else userColor = selectedColorChoice === "white" ? "w" : "b";

    clearSavedGame();
    gameStartedAt = Date.now();
    gameEnded = false; gameStarted = true; isActive = true;
    if (!gameStartedAt) gameStartedAt = Date.now();
    engineFailNotified = false;
    game = new Chess();
    reviewPly = null; reviewLastMove = null;
    uciMoves = []; lastMove = null; lastResult = "*";
    clockSnapshots = [];
    const tc = parseTime(selectedTime);
    userTime = tc.base; botTime = tc.base;
    $("userColorLabel").textContent = userColor === "w" ? "مهره‌های سفید" : "مهره‌های سیاه";
    $("setupBox").hidden = true;
    $("liveBox").hidden = false;
    if (board) board.destroy();
    buildBoard();
    updateTimers();
    startClock();
    $("resultOverlay").classList.remove("open");
    speak("start");
    updateUndoBtn();
    updateTimers();
    if (game.turn() !== userColor) setTimeout(botTurn, 500);
  }
  function resetGame() {
    stopClock();
    clearSavedGame();
    gameEnded = false; gameStarted = false; isActive = false; botThinking = false;
    game = new Chess();
    reviewPly = null; reviewLastMove = null;
    uciMoves = []; lastMove = null;
    clockSnapshots = [];
    clearHintArrow();
    if (window.ChessEngine) ChessEngine.flush();
    $("resultOverlay").classList.remove("open");
    if (board) board.destroy();
    buildBoard();
    const tc = parseTime(selectedTime);
    userTime = tc.base; botTime = tc.base;
    updateTimers();
    updateUndoBtn();
    updateHistory();

  }
  function backToSetup() {
    if (isActive && !gameEnded) {
      openConfirm(function () {
        endGame("resign");
        $("resultOverlay").classList.remove("open");
        showSetup();
      }, "بازی در جریان است — با بازگشت، بازی ناتمام رها می‌شود. ادامه می‌دهی؟");
      return;
    }
    showSetup();
  }
  function showSetup() {
    isActive = false;
    gameStarted = false;
    gameEnded = false;
    stopClock();
    resetGame();
    $("liveBox").hidden = true;
    $("setupBox").hidden = false;
  }

  // ===== راهنمایی (Hint) — یک حرکت قانونی از انجین واقعی =====
  // حالا بعد از پایان بازی هم کار می‌کند: روی موقعیت نمایش‌داده‌شده
  // (مرور یا موقعیت نهایی) بهترین حرکت با فلش نشان داده می‌شود
  async function showHint() {
    if (!gameStarted || gameEnded) {
      return toast("راهنمایی فقط هنگام بازی ممکن است");
    }
    if (botThinking) return toast("ربات در حال فکر کردن است");
    if (game.turn() !== userColor) {
      return toast("الان نوبت تو نیست");
    }
    if (!window.ChessEngine) return toast("انجین در دسترس نیست");
    const btn = $("hintBtn");
    btn.disabled = true;
    try {
      const res = await ChessEngine.ask(game.fen(), { depth: 12, movetime: 600, multiPV: 1 });
      if (res && res.move) {
        clearHintArrow();
        if (board.drawArrows) {
          board.drawArrows([{ from: res.move.from, to: res.move.to, color: "rgba(37, 99, 235, 0.85)" }]);
        }
        const g2 = new Chess(game.fen());
        const mv = g2.move({ from: res.move.from, to: res.move.to, promotion: res.move.promotion || "q" });
        toast(mv ? "پیشنهاد: " + mv.san : "حرکت پیشنهادی آماده شد");
      } else {
        toast("انجین پیشنهادی نداد — دوباره تلاش کن");
      }
    } catch (e) {
      toast("خطای انجین — راهنمایی ممکن نشد");
    }
    btn.disabled = false;
  }

  // ===== برگشت (Undo) — نوبت کامل + وضعیت ساعت‌ها/PGN/FEN =====
  function updateUndoBtn() {
    const canUndo = gameStarted && !gameEnded && !botThinking && uciMoves.length > 0
      && (game.turn() === userColor); // فقط وقتی نوبت کاربر است
    $("undoBtn").disabled = !canUndo;
    // بعد از پایان بازی هر سه دکمه (راهنمایی/برگشت/انصراف) کمرنگ می‌شوند
    $("resignBtn").disabled = !gameStarted || gameEnded;
    $("hintBtn").disabled = !gameStarted || gameEnded;
  }
  function undoMove() {
    if ($("undoBtn").disabled) return;
    // برگرداندن یک نوبت کامل: آخرین نیم‌حرکت ربات (اگر هست) + نیم‌حرکت کاربر
    let steps = 0;
    const lastIsUser = game.turn() === userColor; // نوبت کاربر ⇒ آخرین حرکت ربات بوده
    if (lastIsUser && uciMoves.length >= 2) steps = 2;
    else if (!lastIsUser && uciMoves.length >= 1) steps = 1;
    else return;
    for (let i = 0; i < steps; i++) {
      game.undo();
      uciMoves.pop();
      if (clockSnapshots.length) clockSnapshots.pop();
    }
    const snap = clockSnapshots.length ? clockSnapshots[clockSnapshots.length - 1] : { u: parseTime(selectedTime).base, b: parseTime(selectedTime).base };
    userTime = snap.u; botTime = snap.b;
    const hist = game.history({ verbose: true });
    lastMove = hist.length ? { from: hist[hist.length - 1].from, to: hist[hist.length - 1].to } : null;
    clearHintArrow();
    if (window.ChessEngine) ChessEngine.flush();
    refresh();
    updateHistory();
    updateTimers();
    updateUndoBtn();
    toast("حرکت برگشت — دوباره نوبت توست");
  }

  // ===== انصراف — با تأیید، ثبت یک‌باره =====
  let confirmAction = null;
  function openConfirm(fn, msg) {
    confirmAction = fn;
    document.querySelector("#confirmOverlay .confirm-card p").textContent =
      msg || "آیا می‌خواهی از بازی انصراف بدهی؟";
    $("confirmOverlay").classList.add("open");
  }
  function askResign() {
    if (!isActive || gameEnded) return;
    openConfirm(function () { endGame("resign"); });
  }

  // ===== تاریخچه و PGN — کامپوننت مشترک سایت (pgn-viewer.js) =====
  function updateHistory() {
    const hist = game.history();
    const list = $("historyList");
    // هایلایت = حرکت نمایش‌داده‌شده (مرور) یا آخرین حرکت (زنده)
    const cur = reviewPly !== null ? reviewPly : hist.length;
    window.PGNViewer.render(list, {
      moves: hist,
      currentPly: cur,
      emptyText: "هنوز حرکتی ثبت نشده",
      onGoTo: function (ply) {
        // مرور فقط بعد از پایان بازی — در بازی فعال، تعامل تخته قفل می‌ماند
        if (!gameEnded) return toast("مرور حرکات بعد از پایان بازی فعال می‌شود");
        setReview(ply + 1);
      },
    });
  }
  function buildPgn() {
    const tc = parseTime(selectedTime);
    const whiteName = userColor === "w" ? userInfo.name : selectedBot.name + " (" + selectedBot.latin + ")";
    const blackName = userColor === "b" ? userInfo.name : selectedBot.name + " (" + selectedBot.latin + ")";
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, ".");
    const headers =
      '[Event "ChessHub — بازی با ربات"]\n[Site "ChessHub"]\n[Date "' + date + '"]\n' +
      '[White "' + whiteName + '"]\n[Black "' + blackName + '"]\n' +
      '[Result "' + lastResult + '"]\n[TimeControl "' + (tc.base === Infinity ? "-" : Math.round(tc.base) + "+" + tc.inc) + '"]\n\n';
    const body = game.pgn({ maxWidth: 80, newline: "\n" }) || "";
    return headers + body + " " + lastResult;
  }
  function copyPgn() {
    if (!uciMoves.length) return toast("هنوز حرکتی ثبت نشده!");
    navigator.clipboard.writeText(buildPgn())
      .then(function () { toast("✅ PGN کپی شد"); })
      .catch(function () { toast("کپی نشد"); });
  }
  function downloadPgn() {
    if (!uciMoves.length) return toast("هنوز حرکتی ثبت نشده!");
    const blob = new Blob([buildPgn()], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "chesshub_vs_" + selectedBot.latin + ".pgn";
    a.click();
    URL.revokeObjectURL(a.href);
  }
  // اشتراک: Web Share در مرورگرهای پشتیبان؛ در غیر این صورت کپی/دانلود PGN
  async function shareGame() {
    if (!uciMoves.length) return toast("هنوز حرکتی ثبت نشده!");
    const pgn = buildPgn();
    if (navigator.share) {
      try {
        await navigator.share({ title: "ChessHub — بازی با " + selectedBot.name, text: pgn });
        return;
      } catch (e) { /* کاربر لغو کرد یا خطا → فالبک */ }
    }
    copyPgn();
    downloadPgn();
  }
  // تحلیل: کل PGN به صفحهٔ تحلیل منتقل می‌شود (نه فقط FEN پایانی) —
  // با همان سازوکار موجود «تحلیل در آنالیز» (autopgn)

  // 🎬 مرور بازی — صفحهٔ مستقل game-review با همان حرکات

  // 🔗 اشتراک PGN — 2.19: مثل «کپی PGN»، متن کامل کپی می‌شود و بعد
  // منوی اشتراک باز می‌شود تا همان متن به شبکه‌های اجتماعی فرستاده شود. بدون دانلود.
  async function sharePgn() {
    if (!uciMoves.length) return toast("هنوز حرکتی ثبت نشده!");
    const pgn = buildPgn();
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(pgn);
        copied = true;
      }
    } catch (e) {}
    if (navigator.share) {
      try {
        await navigator.share({ title: "ChessHub — PGN بازی", text: pgn });
      } catch (e) { /* کاربر لغو کرد — کپی قبلاً انجام شده */ }
    }
    toast(copied ? "✅ PGN کپی شد — آمادهٔ فرستادن در شبکه‌های اجتماعی" : "کپی نشد — از «کپی PGN» استفاده کن");
  }

  function openReview() {
    if (!uciMoves.length) return toast("حرکتی برای مرور نیست");
    try {
      sessionStorage.setItem("chesshub_review_game", JSON.stringify({
        pgn: buildPgn(),
        white: userColor === "w" ? userInfo.name : selectedBot.name,
        black: userColor === "b" ? userInfo.name : selectedBot.name,
        playerName: userInfo.name,
        result: lastResult,
        date: new Date().toLocaleDateString("fa-IR"),
        userColor: userColor,
        userAvatar: userInfo.avatar || null,
        bot: { id: selectedBot.id, name: selectedBot.name, latin: selectedBot.latin, rating: selectedBot.faRating },
      }));
      window.location.href = "/game-review";
    } catch (err) {
      toast("انتقال به مرور بازی ممکن نشد");
    }
  }

  function analyzeGame() {
    if (!uciMoves.length) return toast("حرکتی برای تحلیل نیست");
    try {
      localStorage.setItem("chesshub_analyze_pgn", buildPgn());
      window.location.href = "/analysis?autopgn=1";
    } catch (e) { toast("انتقال به تحلیل ممکن نشد"); }
  }
  function toast(msg) {
    let el = document.querySelector(".settings-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "settings-toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  // ===== هویت کاربر — نام از لاگین کوکی‌محور (/api/v1/auth/me) =====
  let mePromise = null;
  function fetchMe() {
    if (!mePromise) {
      // مهمان (بدون کوکی نشانگر) → هیچ درخواست ۴۰۱ بی‌دلیلی نمی‌فرستیم
      if (!(typeof window.ChessHubHasSession === "function" && window.ChessHubHasSession())) { mePromise = Promise.resolve(null); return mePromise; }
      mePromise = fetch("/api/v1/auth/me", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { return (j && j.data && j.data.user) || null; })
        .catch(function () { return null; });
    }
    return mePromise;
  }
  async function loadUser() {
    try {
      const cur = window.ChessHubAuth && ChessHubAuth.current();
      if (cur && cur.name) userInfo.name = cur.name;
    } catch (e) {}
    $("userName").textContent = userInfo.name;
    try {
      const me = await fetchMe();
      if (me && me.name) {
        userInfo.name = me.name;
        $("userName").textContent = me.name;
        if (me.avatar) userInfo.avatar = me.avatar;
      }
    } catch (e) {}
  }

  // ===== آواتار ربات با فالبک محلی: png → jpg → SVG داده‌ای =====
  function setBotAvatar(imgEl, bot) {
    let stage = 0;
    imgEl.style.display = "";
    imgEl.onerror = function () {
      stage++;
      if (stage === 1) imgEl.src = bot.avatarAlt;
      else {
        imgEl.onerror = null;
        // آواتار حرفی با فونت خود سایت — روی canvas، نه SVGِ فونت سیستمی.
        // بلافاصله می‌کشیم؛ اگر فونت بعداً آماده شد، یک بار دیگر با فونت واقعی.
        imgEl.src = BotBrain.letterAvatarDataURL(bot, 96);
        try {
          if (document.fonts && document.fonts.load && !document.fonts.check('800 42px Vazirmatn')) {
            document.fonts.load('800 42px Vazirmatn').then(function () {
              imgEl.src = BotBrain.letterAvatarDataURL(bot, 96, true);
            }).catch(function () {});
          }
        } catch (err) {}
      }
    };
    imgEl.src = bot.avatar;
  }

  // ===== دسته‌ها — آکاردئونی: در هر لحظه فقط یک دسته باز =====
  function renderGroups() {
    const wrap = $("botGroups");
    wrap.innerHTML = "";
    window.CHESSHUB_BOT_GROUPS.forEach(function (g, gi) {
      const cat = document.createElement("div");
      cat.className = "bot-cat" + (gi === 0 ? " open" : ""); // فقط دستهٔ اول در بارگذاری اولیه باز
      const head = document.createElement("button");
      head.type = "button";
      head.className = "bot-cat-head";
      head.setAttribute("aria-expanded", gi === 0 ? "true" : "false");
      head.innerHTML =
        "<b>" + g.title + "</b>" +
        '<span class="count">' + fa(g.bots.length) + " ربات</span>" +
        '<i class="fas fa-chevron-down chev"></i>';
      const body = document.createElement("div");
      body.className = "bot-cat-body";
      const inner = document.createElement("div");
      inner.className = "bot-cat-inner";
      const row = document.createElement("div");
      row.className = "bot-grid";
      g.bots.forEach(function (bot) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "bot-chip" + (selectedBot && selectedBot.id === bot.id ? " active" : "");
        chip.innerHTML =
          '<div class="mini-avatar"><img alt="' + bot.name + '" /></div>' +
          '<div class="cname">' + bot.name + "</div>" +
          '<div class="cmeta">ریتینگ ' + bot.faRating + "</div>";
        setBotAvatar(chip.querySelector("img"), bot);
        chip.addEventListener("click", function () {
          selectedBot = bot;
          syncSelectedBot();
          row.querySelectorAll(".bot-chip").forEach(function (e) { e.classList.remove("active"); });
          chip.classList.add("active");
          saveLast();
          // چیپ انتخاب‌شده کامل داخل دید بماند — لبهٔ بالا گم نشود
          setTimeout(function () { try { chip.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (err) {} }, 50);
          if (gameStarted && !gameEnded) resetGame();
        });
        row.appendChild(chip);
      });
      inner.appendChild(row);
      body.appendChild(inner);
      cat.appendChild(head);
      cat.appendChild(body);
      // باز و بسته شدن با کلیک؛ بازکردن هر دسته، بقیه را می‌بندد
      head.addEventListener("click", function () {
        const willOpen = !cat.classList.contains("open");
        wrap.querySelectorAll(".bot-cat").forEach(function (c) {
          c.classList.remove("open");
          const h = c.querySelector(".bot-cat-head");
          if (h) h.setAttribute("aria-expanded", "false");
        });
        if (willOpen) {
          cat.classList.add("open");
          head.setAttribute("aria-expanded", "true");
        }
      });
      wrap.appendChild(cat);
    });
  }
  function syncSelectedBot() {
    $("botName").textContent = selectedBot.name;
    $("botRating").textContent = "ریتینگ " + selectedBot.faRating;
    setBotAvatar($("botAvatarImg"), selectedBot);

  }
  function syncOptionsUI() {
    document.querySelectorAll("#colorGroup .color-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.color === selectedColorChoice);
    });
    document.querySelectorAll("#timeGroup .chip-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.time === selectedTime);
    });
    updateSummary();
  }
  function updateSummary() {
    const color = selectedColorChoice === "white" ? "سفید" : selectedColorChoice === "black" ? "سیاه" : "تصادفی";
    const tc = parseTime(selectedTime);
    $("optSummary").innerHTML = color + " · <b dir=\"ltr\">" + tc.label + "</b>";
  }


  // ===== ادامهٔ بازی بعد از ترک صفحه =====
  // وضعیت بازی زنده در localStorage می‌ماند؛ برگشتن به صفحه = ادامه از
  // همان‌جا. تایم هم چون فقط وقتی صفحه دیده می‌شود می‌دود، منصفانه می‌ماند.
  var SAVE_KEY = "chesshub_enginegame_active";
  function saveActiveGame() {
    if (!isActive || gameEnded || !uciMoves.length) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        bot: selectedBot,
        color: userColor,
        time: selectedTime,
        uci: uciMoves,
        ut: userTime,
        bt: botTime,
        t: Date.now(),
      }));
    } catch (err) {}
  }
  function clearSavedGame() {
    try { localStorage.removeItem(SAVE_KEY); } catch (err) {}
  }
  function resumeSavedGame(p) {
    try {
      if (!p || !p.uci || !p.uci.length) return clearSavedGame();
      selectedBot = p.bot || selectedBot;
      selectedColorChoice = p.color === "b" ? "black" : p.color === "w" ? "white" : "random";
      userColor = p.color || "w";
      selectedTime = p.time || "0";
      const g = new Chess();
      for (let i = 0; i < p.uci.length; i++) {
        const u = p.uci[i];
        if (!g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" })) throw new Error("bad move");
      }
      game = g;
      uciMoves = p.uci.slice();
      const lastU = uciMoves[uciMoves.length - 1];
      lastMove = lastU ? { from: lastU.slice(0, 2), to: lastU.slice(2, 4) } : null;
      userTime = typeof p.ut === "number" ? p.ut : Infinity;
      botTime = typeof p.bt === "number" ? p.bt : Infinity;
      gameEnded = false; gameStarted = true; isActive = true;
    if (!gameStartedAt) gameStartedAt = Date.now();
      engineFailNotified = false; botThinking = false;
      reviewPly = null; reviewLastMove = null; lastResult = "*";
      clockSnapshots = [];
      syncSelectedBot();
      syncOptionsUI();
      updateSummary();
      $("userColorLabel").textContent = userColor === "w" ? "مهره‌های سفید" : "مهره‌های سیاه";
      $("setupBox").hidden = true;
      $("liveBox").hidden = false;
      if (board) board.destroy();
      buildBoard();
      refresh();
      updateTimers();
      startClock();
      updateHistory();
      updateUndoBtn();
      $("resultOverlay").classList.remove("open");
      if (game.turn() !== userColor) setTimeout(botTurn, 700);
      saveActiveGame();
      toast("🎲 بازی قبلی‌ات برگرداندیم — از همان‌جا ادامه بده");
    } catch (err) {
      clearSavedGame();
    }
  }
  function readSavedGame() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); } catch (err) { return null; }
  }
  // ذخیرهٔ دوره‌ای + ذخیره هنگام خروج از صفحه
  setInterval(function () { saveActiveGame(); }, 8000);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) saveActiveGame();
  });
  window.addEventListener("pagehide", saveActiveGame);
  window.addEventListener("beforeunload", saveActiveGame);

  function saveLast() {
    try {
      localStorage.setItem("chesshub_enginegame_last", JSON.stringify({
        botId: selectedBot ? selectedBot.id : null,
        color: selectedColorChoice,
        time: selectedTime,
        optionsOpened: optionsEverOpened,
      }));
    } catch (e) {}
  }
  let optionsEverOpened = false;
  function loadLast() {
    try {
      const s = JSON.parse(localStorage.getItem("chesshub_enginegame_last"));
      if (s && s.botId) selectedBot = BotBrain.pickBotById(s.botId);
      // ⚠️ رنگ/زمان ذخیره‌شده فقط وقتی اعمال می‌شود که کاربر Options را
      // باز کرده باشد — Play خالی = پیش‌فرض سند (بی‌زمان + سفید)
      if (s && ["white", "black", "random"].indexOf(s.color) >= 0 && s.optionsOpened) selectedColorChoice = s.color;
      if (s && s.time && s.optionsOpened) selectedTime = s.time;
      if (s && s.optionsOpened) optionsEverOpened = true;
    } catch (e) {}
  }

  // ===== راه‌اندازی =====
  async function init() {
    if (typeof Chess === "undefined") return;
    window.ChessEngine.init();
    loadLast();
    if (!selectedBot) selectedBot = window.CHESSHUB_BOTS[0];
    loadUser();
    syncSelectedBot();
    syncOptionsUI();
    renderGroups();

    // ♟️ اول مهره‌های کاربر پیش‌بارگذاری شود، بعد تخته ساخته شود
    if (window.ChessUtils && ChessUtils.loadPieces) {
      try { await ChessUtils.loadPieces(); } catch (e) {}
    }
    buildBoard();
    const tc = parseTime(selectedTime);
    userTime = tc.base; botTime = tc.base;
    updateTimers();
    updateUndoBtn();

    $("playBtn").addEventListener("click", startGame);
    $("backToSetupBtn").addEventListener("click", backToSetup);
    $("resignBtn").addEventListener("click", askResign);
    $("hintBtn").addEventListener("click", showHint);
    $("undoBtn").addEventListener("click", undoMove);
    $("confirmYes").addEventListener("click", function () {
      $("confirmOverlay").classList.remove("open");
      if (confirmAction) { const f = confirmAction; confirmAction = null; f(); }
    });
    $("confirmNo").addEventListener("click", function () {
      $("confirmOverlay").classList.remove("open");
      confirmAction = null;
    });

    // Options → «تنظیمات بازی»: یک دستهٔ واقعی — همان رفتار دسته‌های بات
    function openOptions() {
      optionsEverOpened = true;
      $("optionsAnchor").classList.add("open");
      $("optionsToggle").setAttribute("aria-expanded", "true");
      // مثل دسته‌ها: بعد از بازشدن، تنظیمات جلوی چشم می‌آید — نه در عالم غیب
      // (اسکرول دستی بعد از پایان ترنزیشن، چون scrollIntoView وسط انیمیشن
      // اندازهٔ نهایی را نمی‌بیند)
      setTimeout(function () {
        try {
          const box = document.querySelector(".setup-scroll");
          if (!box) return;
          const delta = $("optionsAnchor").getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
          if (delta > 0) box.scrollTo({ top: box.scrollTop + delta + 12, behavior: "smooth" });
        } catch (err) {}
      }, 400);
      saveLast();
    }
    function closeOptions() {
      $("optionsAnchor").classList.remove("open");
      $("optionsToggle").setAttribute("aria-expanded", "false");
    }
    $("optionsToggle").addEventListener("click", function () {
      if ($("optionsAnchor").classList.contains("open")) closeOptions();
      else openOptions();
    });

    $("resultRematch").addEventListener("click", function () {
      $("resultOverlay").classList.remove("open");
      resetGame();
      setTimeout(startGame, 120);
    });
    $("resultAnalyze").addEventListener("click", openReview);
    $("resultShare").addEventListener("click", sharePgn);
    $("reviewShareBtn").addEventListener("click", sharePgn);
    $("resultClose").addEventListener("click", function () {
      // قانون سند: بستن پنجره ≠ بازی جدید — همان تخته و تاریخچهٔ نهایی
      // می‌ماند، بازی تمام‌شده است و مرور حرکات از فهرست PGN ممکن است
      $("resultOverlay").classList.remove("open");
    });
    $("reviewBtn").addEventListener("click", openReview);
    $("copyPgnBtn").addEventListener("click", copyPgn);
    $("downloadPgnBtn").addEventListener("click", downloadPgn);

    document.querySelectorAll("#colorGroup .color-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        selectedColorChoice = b.dataset.color;
        optionsEverOpened = true;
        syncOptionsUI();
        saveLast();
        updateSummary();
        if (gameStarted && !gameEnded) resetGame();
      });
    });
    document.querySelectorAll("#timeGroup .chip-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        selectedTime = b.dataset.time;
        optionsEverOpened = true;
        syncOptionsUI();
        saveLast();
        if (gameStarted && !gameEnded) resetGame();
        else {
          const tc2 = parseTime(selectedTime);
          userTime = tc2.base; botTime = tc2.base;
          updateTimers();
        }
      });
    });

    document.addEventListener("pieceSetChanged", function () { refresh(); });
    document.addEventListener("themeChanged", function () { refresh(); });
  }

  // v6.6 — تاریخچه در نخستین بوت صفحه تازه می‌شود
  refreshBotHistory();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // 🎲 اگر بازی نیمه‌کاره‌ای از قبل مانده، همین اول ادامه‌اش بده — نه از صفر
  setTimeout(function () {
    const saved = readSavedGame();
    if (saved && saved.uci && saved.uci.length) resumeSavedGame(saved);
  }, 350);
})();
