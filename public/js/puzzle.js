/**
 * ♟️ ChessHub — پازل روز (js/puzzle.js v2.0 — بازطراحی طبق سند پازل)
 * ------------------------------------------------------------
 * • آرشیو تاریخ‌دار: هر روز (کلید جلالی «jy-jm-jd») به‌طور قطعی به یکی از
 *   پازل‌های واقعی puzzles-daily.js نگاشت می‌شود: index = dayNumber mod N.
 *   این نگاشت مستقل از منطقهٔ زمانی است — برای یک تاریخ، همهٔ دستگاه‌ها
 *   همان پازل را می‌بینند. «امروز» از تاریخ محلی مرورگر تعیین می‌شود و
 *   لینک اشتراک‌گذاری همیشه کلید صریح تاریخ را حمل می‌کند.
 * • سه فرصت (قلب): خطای واقعی روی راه‌حل، یک قلب کم می‌کند؛ صفر = پایان تلاش.
 * • وضعیت هر روز (قلب‌ها، حرکات، حل‌شده) در localStorage حفظ می‌شود.
 * • پس از حل: اشتراک‌گذاری (Web Share / کپی لینک) + «تحلیل موقعیت» با
 *   دست‌دادن sessionStorage یک‌بارمصرف به /analysis?import=1.
 * • دادهٔ ساختگی ممنوع: هر روزِ گذشته همان پازلی است که طبق همین نگاشت
 *   نمایش داده می‌شد؛ اگر دیتاست خالی باشد فقط پیام شفاف می‌بینیم.
 */
(function () {
  'use strict';

  /* ---------- تقویم جلالی (الگوریتم استاندارد — بدون وابستگی جدید) ---------- */
  function div(a, b) { return ~~(a / b); }
  function toJalaali(gy, gm, gd) {
    const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let jy = gy <= 1600 ? 0 : 979;
    const gy2 = gy <= 1600 ? gy - 621 : gy - 1600;
    let days =
      365 * gy2 + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) - 80 +
      gd + g_d_m[gm - 1] + (gm > 2 && ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0) ? 1 : 0);
    jy += 33 * div(days, 12053);
    days %= 12053;
    jy += 4 * div(days, 1461);
    days %= 1461;
    if (days > 365) {
      jy += div(days - 1, 365);
      days = (days - 1) % 365;
    }
    const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
    const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
    return { jy, jm, jd };
  }
  function toGregorian(jy, jm, jd) {
    // وارون دقیقِ toJalaali با جست‌وجوی دودویی روی روز گریگوری (بازهٔ 1900–2200)
    let lo = new Date(1900, 0, 1).getTime(), hi = new Date(2200, 0, 1).getTime();
    const target = { jy: jy, jm: jm, jd: jd };
    let g = new Date(Math.floor((lo + hi) / 2));
    while (hi - lo > 43200000) {
      const mid = Math.floor((lo + hi) / 2);
      g = new Date(mid);
      const j = toJalaali(g.getFullYear(), g.getMonth() + 1, g.getDate());
      const c = j.jy !== target.jy ? j.jy - target.jy : j.jm !== target.jm ? j.jm - target.jm : j.jd - target.jd;
      if (c < 0) lo = mid;
      else if (c > 0) hi = mid;
      else break;
    }
    return { gy: g.getFullYear(), gm: g.getMonth() + 1, gd: g.getDate() };
  }
  const JMONTH_FA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const JMONTH_LEN = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29]; // اسفند در سال کبیسه 30
  function isLeapJ(jy) {
    // کبیسه‌های 33سالهٔ الگوریتم بالا
    const mod = (jy % 33 + 33) % 33;
    return [1, 5, 9, 13, 17, 22, 26, 30].indexOf(mod) !== -1;
  }
  function monthLen(jy, jm) { return jm === 12 && isLeapJ(jy) ? 30 : JMONTH_LEN[jm - 1]; }
  function todayJ() {
    const n = new Date();
    return toJalaali(n.getFullYear(), n.getMonth() + 1, n.getDate());
  }
  function cmpJ(a, b) {
    return a.jy !== b.jy ? a.jy - b.jy : a.jm !== b.jm ? a.jm - b.jm : a.jd - b.jd;
  }
  function addDaysJ(j, n) {
    const g = toGregorian(j.jy, j.jm, j.jd);
    const d = new Date(g.gy, g.gm - 1, g.gd + n);
    return toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  function key(j) { return j.jy + '-' + String(j.jm).padStart(2, '0') + '-' + String(j.jd).padStart(2, '0'); }
  function parseKey(k) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || ''));
    if (!m) return null;
    const jy = +m[1], jm = +m[2], jd = +m[3];
    if (jm < 1 || jm > 12 || jd < 1 || jd > monthLen(jy, jm)) return null;
    return { jy, jm, jd };
  }
  function formatJ(j) { return j.jd + ' ' + JMONTH_FA[j.jm - 1] + ' ' + j.jy; }
  // شمارهٔ خطی روز از مبدأ 1404/1/1 — برای نگاشت قطعی پازل
  function dayNumber(j) {
    let n = 0;
    if (j.jy >= 1404) {
      for (let y = 1404; y < j.jy; y++) n += 366 - (isLeapJ(y) ? 0 : 1);
    } else {
      for (let y = j.jy; y < 1404; y++) n -= 366 - (isLeapJ(y) ? 0 : 1);
    }
    for (let m = 1; m < j.jm; m++) n += monthLen(j.jy, m);
    return n + j.jd;
  }
  function weekDay(j) {
    const g = toGregorian(j.jy, j.jm, j.jd);
    return new Date(g.gy, g.gm - 1, g.gd).getDay(); // 0=یکشنبه
  }

  /* ---------- وضعیت ---------- */
  const DP = {
    game: null, sol: [], step: 0, userColor: 'w', board: null, busy: false,
    puzzle: null, solved: false, hearts: 3, played: [], // حرکات اعمال‌شده (uci) برای بازسازی و تحلیل
  };
  const MAX_HEARTS = 3;
  const MIN_J = { jy: 1405, jm: 7, jd: 1 }; // مبدأ آرشیو: 1 مهر (سال جاری) — تا امروز
  const STATE_KEY = 'chesshub_daily_state_v2';
  // حالت مینی (پازل کوچک صفحهٔ اصلی): بدون نوار تاریخ/قلب/وضعیت
  // (نشانهٔ حالت کامل: دکمهٔ نوار تاریخ dpDateBtn — ایندکس dpDateLabel را برای متن خودش دارد)
  const MINI = typeof document !== 'undefined' && !document.getElementById('dpDateBtn');
  let selJ = null;    // روز انتخاب‌شده
  let calJ = null;    // ماه جاری تقویم

  function el(id) { return document.getElementById(id); }
  const FA = '۰۱۲۳۴۵۶۷۸۹';
  function fa(n) { return String(n); } /* ارقام انگلیسی */
  function toFa(n) { try { return Number(n).toLocaleString('en-US'); } catch (e) { return fa(n); } }

  /* ---------- نگاشت قطعی روز → پازل ---------- */
  function puzzleIndexFor(j) {
    const list = window.PUZZLES_DAILY || [];
    if (!list.length) return -1;
    const n = dayNumber(j);
    return Math.abs(n % list.length);
  }

  /* ---------- ذخیرهٔ وضعیت هر روز ---------- */
  function allState() {
    if (MINI) return {};
    try { return JSON.parse(localStorage.getItem(STATE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveState() {
    if (MINI) return;
    const s = allState();
    s[key(selJ)] = { s: DP.solved ? 1 : 0, h: DP.hearts, mv: DP.played.slice(), at: Date.now() };
    try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {}
  }
  function loadSaved(k) { return allState()[k] || null; }
  function clearState(k) {
    if (MINI) return;
    const s = allState();
    delete s[k];
    try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {}
  }

  /* ---------- پیام و رابط ---------- */
  function message(kind, text) {
    const m = el('dpMessage');
    if (!m) return;
    m.className = 'dp-message ' + kind;
    m.innerHTML = text;
  }
  function renderTurn() {
    const chip = el('dpTurnChip'), dot = el('dpTurnDot');
    if (!chip) return;
    if (DP.solved) {
      chip.classList.add('solved');
      chip.innerHTML = '<i class="fas fa-circle-check"></i> پازل حل شد';
      return;
    }
    chip.classList.remove('solved');
    const t = DP.game ? DP.game.turn() : 'w';
    if (dot) dot.className = 'pturn-dot ' + (t === 'w' ? 'white' : 'black');
    chip.innerHTML = '<span class="pturn-dot ' + (t === 'w' ? 'white' : 'black') + '"></span> نوبت ' + (t === 'w' ? 'سفید' : 'سیاه') + ' است';
  }
  function renderHearts() {
    const wrap = el('dpHearts');
    if (!wrap) return;
    wrap.querySelectorAll('.pheart').forEach(function (h, i) {
      h.classList.toggle('lost', i >= DP.hearts);
    });
    wrap.setAttribute('aria-label', 'فرصت‌های باقی‌مانده: ' + toFa(DP.hearts) + ' از ' + toFa(MAX_HEARTS));
  }
  function renderProgress() {
    // شمارش بر پایهٔ حرکات کاربر (نه نیم‌حرکت‌ها)
    const total = Math.max(1, Math.ceil((DP.sol.length - 1) / 2));
    const done = Math.max(0, Math.ceil((DP.step - 1) / 2));
    const fill = el('dpFill');
    if (fill) fill.style.width = (done / total) * 100 + '%';
    const txt = el('dpProgressTxt');
    if (txt) txt.textContent = 'حرکت ' + fa(done) + ' از ' + fa(total);
  }
  function renderMeta() {
    const m = el('dpMeta');
    const bits = [];
    if (DP.puzzle && DP.puzzle.rating) bits.push('<span><i class="fas fa-gauge-high"></i> امتیاز ' + toFa(DP.puzzle.rating) + '</span>');
    if (DP.puzzle && DP.puzzle.themes && DP.puzzle.themes.length) {
      bits.push('<span><i class="fas fa-tags"></i> ' + DP.puzzle.themes.slice(0, 3).join('، ') + '</span>');
    }
    if (m) m.innerHTML = bits.join('');
    // چیپ‌های مینی‌مونت صفحهٔ اصلی
    const dn = el('dpDayNum');
    if (dn && DP.puzzle) dn.textContent = toFa(dayNumber(selJ));
    const colorEl = el('dpColor');
    if (colorEl) {
      colorEl.innerHTML =
        '<i class="fas fa-chess-' + (DP.userColor === 'w' ? 'pawn' : 'crown') + '"></i> بازی با مهره‌های ' +
        (DP.userColor === 'w' ? 'سفید' : 'سیاه');
    }
    const ratingEl = el('dpRating');
    if (ratingEl && DP.puzzle) ratingEl.innerHTML = '<i class="fas fa-gauge-high"></i> امتیاز ' + toFa(DP.puzzle.rating || '—');
    const themesEl = el('dpThemes');
    if (themesEl && DP.puzzle) themesEl.innerHTML = '<i class="fas fa-tags"></i> ' + ((DP.puzzle.themes || []).join('، ') || 'تاکتیک');
    const dl = el('dpDateLabelMini');
    if (dl) dl.textContent = 'مسئله امروز (' + fa(formatJ(selJ)) + ') — فردا پازل تازه‌ای می‌آید';
    if (MINI) {
      const dlm = el('dpDateLabel');
      if (dlm) dlm.textContent = 'مسئله امروز (' + fa(formatJ(selJ)) + ') — فردا پازل تازه‌ای می‌آید';
    }
  }
  function setSolvedUI(on) {
    const s = el('dpSolved');
    if (s) s.hidden = !on;
    // «تحلیل موقعیت» فقط پس از حل موفق؛ اشتراک‌گذاری جدا کنترل می‌شود
    const an = el('dpAnalyzeBtn');
    if (an) an.hidden = !on;
    // «از نو»: روزهای حل‌شده (هر روزی) و امروز دکمه دارند؛
    // روز گذشتهٔ حل‌نشده دکمه ندارد (تکرارِ از نو برایش معنا ندارد)
    const rb = el('dpResetBtn');
    if (rb && !MINI) rb.hidden = !(on || !selJ || cmpJ(selJ, todayJ()) === 0);
  }
  function setShareUI(on) {
    // اشتراک‌گذاری از ابتدای پازل در دسترس است
    const sh = el('dpShareBtn');
    if (sh) sh.hidden = !on;
  }
  function setFailedUI(on) {
    const f = el('dpFailed');
    if (f) f.hidden = !on;
  }

  /* ---------- بارگذاری یک روز ---------- */
  function loadDay(j) {
    selJ = { jy: j.jy, jm: j.jm, jd: j.jd };
    DP.solved = false; DP.busy = false; DP.played = []; DP.hearts = MAX_HEARTS;
    setSolvedUI(false); setFailedUI(false);
    closeCal();

    const idx = puzzleIndexFor(selJ);
    const list = window.PUZZLES_DAILY || [];
    if (!MINI) {
      el('dpDateLabel').textContent = fa(formatJ(selJ)) + (cmpJ(selJ, todayJ()) === 0 ? ' — امروز' : '');
      el('dpNextDay').disabled = cmpJ(selJ, todayJ()) >= 0;
      el('dpPrevDay').disabled = cmpJ(selJ, MIN_J) <= 0;
    }

    if (idx < 0) {
      DP.puzzle = null;
      message('info', 'در حال حاضر دادهٔ پازلی برای این روز موجود نیست — به‌زودی با پازل‌های واقعی بیشتر تکمیل می‌شود.');
      el('dpBoard').innerHTML = '';
      setShareUI(false);
      renderTurn(); renderHearts(); renderProgress(); renderMeta();
      return;
    }

    DP.puzzle = list[idx];
    DP.sol = DP.puzzle.moves.slice();
    DP.userColor = DP.puzzle.userColor === 'white' ? 'w' : 'b';
    DP.game = new Chess(DP.puzzle.fen);
    DP.step = 0;

    // بازیابی وضعیت ذخیره‌شدهٔ این روز (فقط صفحهٔ کامل؛ ایندکس بدون وضعیت است)
    const saved = MINI ? null : loadSaved(key(selJ));
    if (saved && saved.mv && saved.mv.length) {
      DP.played = saved.mv.filter(function (u) { return typeof u === 'string' && u.length >= 4; });
      DP.hearts = Math.min(MAX_HEARTS, Math.max(0, saved.h | 0));
      DP.played.forEach(function (u) {
        try {
          DP.game.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4) || undefined });
          DP.step += 1;
        } catch (e) {}
      });
      DP.solved = !!saved.s && DP.step >= DP.sol.length;
    }

    buildBoard();
    renderBoard({});
    // حرکت اول حریف خودکار زده می‌شود (فقط وقتی بازی از شروعِ موقعیت است)
    if (DP.step === 0 && DP.sol.length) applyUci(DP.sol[0]);
    renderTurn(); renderHearts(); renderProgress(); renderMeta();
    setSolvedUI(DP.solved);
    setShareUI(!MINI); // اشتراک‌گذاری از ابتدا (فقط صفحهٔ کامل پازل)

    if (DP.solved) {
      setFailedUI(false);
      message('info', 'این پازل را قبلاً حل کرده‌ای — می‌توانی موقعیت را تحلیل کنی یا از نو تمرین کنی.');
    } else if (DP.hearts === 0) {
      setFailedUI(true);
      message('error', 'فرصت‌های این روز تمام شده — با «تلاش دوباره» از اول شروع کن.');
    } else {
      message('info', 'بهترین حرکت را پیدا کن — مهره را بکش یا تپ کن.');
    }
  }

  function buildBoard() {
    if (DP.board) DP.board.destroy();
    DP.board = ChessBoardUI.create({
      boardEl: el('dpBoard'),
      arrowsEl: el('dpArrows'),
      getGame: function () { return DP.game; },
      canMove: function () { return !DP.solved && !DP.busy && DP.hearts > 0; },
      userColor: function () { return DP.userColor; },
      onAttempt: function (from, to, promo) { return onAttempt(from, to, promo); },
    });
    DP.board.build();
  }
  function renderBoard(o) { if (DP.board) DP.board.render(o || {}); }

  /* ---------- منطق حرکت با سه قلب ---------- */
  function applyUci(u) {
    try {
      DP.game.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4) || undefined });
    } catch (e) { return false; }
    DP.step += 1;
    DP.played.push(u);
    DP.board.render({ lastMove: { from: u.slice(0, 2), to: u.slice(2, 4) } });
    renderProgress(); renderTurn();
    return true;
  }

  function onAttempt(from, to, promo) {
    if (DP.solved || DP.busy || DP.hearts <= 0) return false;
    const expected = DP.sol[DP.step];
    if (!expected) return false;
    // اعتبارسنجی قوانین شطرنج + تطابق با راه‌حل
    let legal = null;
    try {
      legal = DP.game.move({ from: from, to: to, promotion: (promo || 'q') });
    } catch (e) { legal = null; }
    if (!legal) return false; // حرکت غیرقانونی — تخته برمی‌گرداند، قلب کم نمی‌شود
    DP.game.undo();
    const uci = legal.from + legal.to + (legal.promotion || '');
    if (uci !== expected) {
      DP.hearts -= 1;
      renderHearts();
      saveState();
      window.ChessHub && ChessHub.Sound && ChessHub.Sound.play('move');
      if (DP.hearts === 0) {
        setFailedUI(true);
        message('error', 'این حرکت راه‌حل نبود — فرصت‌ها تمام شد؛ با «تلاش دوباره» از اول شروع کن.');
      } else {
        message('error', 'این حرکت راه‌حل نیست — یک فرصت کم شد (' + toFa(DP.hearts) + ' باقی مانده).');
      }
      return false;
    }
    // حرکت درست
    applyUci(uci);
    window.ChessHub && ChessHub.Sound && ChessHub.Sound.play('move');
    if (DP.step >= DP.sol.length) {
      dpSolved();
      return true;
    }
    message('success', 'درست بود ✓');
    DP.busy = true;
    setTimeout(function () {
      const reply = DP.sol[DP.step];
      if (reply) applyUci(reply);
      DP.busy = false;
      saveState();
      if (DP.step >= DP.sol.length) { dpSolved(); return; }
      message('info', 'حریف جواب داد — ادامه بده.');
    }, 500);
    saveState();
    return true;
  }

  function dpSolved() {
    DP.solved = true;
    DP.busy = false;
    saveState();
    setSolvedUI(true);
    setFailedUI(false);
    renderTurn();
    message('success', 'آفرین، پازل را حل کردی!');
  }

  function resetDay(keepHearts) {
    if (!DP.puzzle) return;
    clearState(key(selJ));
    DP.solved = false; DP.busy = false; DP.played = []; DP.step = 0;
    DP.hearts = keepHearts === true ? DP.hearts : MAX_HEARTS;
    setSolvedUI(false); setFailedUI(false);
    DP.game = new Chess(DP.puzzle.fen);
    buildBoard();
    renderBoard({});
    if (DP.sol.length) applyUci(DP.sol[0]); // حرکت اول حریف
    renderTurn(); renderHearts(); renderProgress();
    message('info', 'بهترین حرکت را پیدا کن — مهره را بکش یا تپ کن.');
  }

  /* ---------- حل‌شده: اشتراک‌گذاری و تحلیل ---------- */
  function puzzleLink() {
    return location.origin + '/puzzle?date=' + key(selJ);
  }
  function playedSanPgn() {
    const g = new Chess(DP.puzzle.fen);
    const sans = [];
    DP.played.forEach(function (u) {
      try { const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.slice(4) || undefined }); if (m) sans.push(m.san); } catch (e) {}
    });
    let pgn = '[FEN "' + DP.puzzle.fen + '"]\n[SetUp "1"]\n[Event "ChessHub Puzzle ' + key(selJ) + '"]\n';
    pgn += DP.userColor === 'b' ? '[White "ChessHub User"]\n' : '[Black "ChessHub User"]\n';
    pgn += '\n';
    if (DP.userColor === 'b') {
      // سفید شروع می‌کند: 1. و1 س1  2. و2 س2 …
      for (let i = 0; i < sans.length; i += 2) {
        pgn += (i / 2 + 1) + '. ' + sans[i] + (sans[i + 1] ? ' ' + sans[i + 1] : '') + ' ';
      }
    } else {
      // FEN نوبت سیاه است — حرکت اول حریف (سیاه) با «1…» شروع می‌شود
      if (sans.length) pgn += '1... ' + sans[0] + ' ';
      for (let i = 1; i < sans.length; i += 2) {
        pgn += Math.ceil(i / 2 + 1) + '. ' + sans[i] + (sans[i + 1] ? ' ' + sans[i + 1] : '') + ' ';
      }
    }
    return pgn.trim();
  }
  function sharePuzzle() {
    const url = puzzleLink();
    const text = 'پازل روز ChessHub — ' + formatJ(selJ);
    if (navigator.share) {
      navigator.share({ title: 'پازل روز ChessHub', text: text, url: url }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        message('success', 'لینک همین روز کپی شد — هرجا باز شود همین پازل باز می‌شود.');
      }).catch(function () {
        window.prompt('لینک پازل:', url);
      });
    } else {
      window.prompt('لینک پازل:', url);
    }
  }
  function sendToAnalysis() {
    if (!DP.puzzle || !DP.played.length) return;
    const payload = {
      date: key(selJ),
      puzzleId: 'daily-' + key(selJ),
      fen: DP.puzzle.fen,
      color: DP.userColor,           // رنگ بازیکن / سمت شروع‌کنندهٔ کاربر
      moves: DP.played.slice(),      // حرکات کاربر + پاسخ‌های اجباری حریف، به ترتیب
      pgn: playedSanPgn(),
      orient: DP.userColor,
      ts: Date.now(),
    };
    try {
      sessionStorage.setItem('chesshub_analysis_import', JSON.stringify(payload));
      location.href = '/analysis?import=1';
    } catch (e) {
      message('error', 'انتقال به تحلیل ممکن نشد — حافظهٔ مرورگر اجازه نداد.');
    }
  }

  /* ---------- تقویم پاپ‌آور ---------- */
  const WEEK_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']; // شنبه تا جمعه؛ ستون اول (راست در RTL) شنبه است
  function closeCal() {
    const c = el('dpCal');
    if (c) c.hidden = true;
    const b = el('dpDateBtn');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function renderCal() {
    if (!calJ) calJ = { jy: todayJ().jy, jm: todayJ().jm };
    el('calTitle').textContent = JMONTH_FA[calJ.jm - 1] + ' ' + fa(calJ.jy);
    const t = todayJ();
    el('calPrev').disabled = cmpJ({ jy: calJ.jy, jm: calJ.jm, jd: 1 }, MIN_J) <= 0;
    el('calNext').disabled = calJ.jy === t.jy && calJ.jm >= t.jm;
    el('calWeek').innerHTML = WEEK_FA.map(function (w) { return '<span>' + w + '</span>'; }).join('');
    const grid = el('calGrid');
    grid.innerHTML = '';
    // ستون اول = شنبه؛ getDay: شنبه=6 → ایندکس = (day+1)%7
    const firstWd = (weekDay({ jy: calJ.jy, jm: calJ.jm, jd: 1 }) + 1) % 7;
    for (let i = 0; i < firstWd; i++) grid.appendChild(document.createElement('span'));
    const len = monthLen(calJ.jy, calJ.jm);
    for (let d = 1; d <= len; d++) {
      const j = { jy: calJ.jy, jm: calJ.jm, jd: d };
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'pdate-day';
      cell.textContent = fa(d);
      const future = cmpJ(j, todayJ()) > 0;
      const before = cmpJ(j, MIN_J) < 0;
      if (future || before) cell.disabled = true;
      if (cmpJ(j, todayJ()) === 0) cell.classList.add('today');
      if (selJ && cmpJ(j, selJ) === 0) cell.classList.add('active');
      const saved = loadSaved(key(j));
      if (saved && saved.s) cell.classList.add('solved');
      cell.title = fa(formatJ(j)) + (future ? ' — روز آینده' : '');
      cell.addEventListener('click', function () {
        loadDay(j);
        renderCal();
      });
      grid.appendChild(cell);
    }
  }

  /* ---------- راه‌اندازی ---------- */
  // حالت مینی — پازل کوچک صفحهٔ اصلی (بخش تأییدشده؛ بدون تاریخ/قلب/وضعیت)
  function mountMini() {
    selJ = todayJ();
    const startMini = function () { loadDay(selJ); };
    if (window.ChessUtils && ChessUtils.loadPieces) {
      ChessUtils.loadPieces().finally(startMini);
    } else startMini();

    const rb = el('dpResetBtn');
    if (rb) rb.addEventListener('click', function () {
      if (!DP.puzzle) return;
      DP.solved = false; DP.busy = false; DP.played = []; DP.step = 0;
      DP.hearts = MAX_HEARTS;
      setSolvedUI(false); setFailedUI(false);
      DP.game = new Chess(DP.puzzle.fen);
      buildBoard();
      renderBoard({});
      if (DP.sol.length) applyUci(DP.sol[0]);
      renderTurn(); renderHearts(); renderProgress();
      message('info', 'بهترین حرکت را پیدا کن — مهره را بکش یا تپ کن.');
    });
    const hb = el('dpHintBtn');
    if (hb) hb.addEventListener('click', function () {
      if (DP.solved || !DP.board) return;
      const next = DP.sol[DP.step];
      if (next) {
        DP.board.drawArrows([{ from: next.slice(0, 2), to: next.slice(2, 4), color: 'rgba(37, 99, 235, 0.85)' }]);
        message('info', 'مهره‌ای که باید حرکت بدهی با <b>فلش آبی</b> نشان داده شد');
      }
    });
    const lc = el('dpLoginCta');
    if (lc && typeof window.__openAuthModal === 'function') {
      lc.addEventListener('click', function () { window.__openAuthModal('register'); });
    }
  }

  // حالت کامل — صفحهٔ /puzzle با نوار تاریخ، سه قلب و تحلیل
  function init() {
    if (!el('dpBoard') || typeof Chess === 'undefined' || typeof ChessBoardUI === 'undefined') return;
    if (MINI) { mountMini(); return; }

    // تاریخ از لینک (?date=) — همان تاریخِ همان پازل در هر دستگاه؛ وگرنه امروز
    const q = new URLSearchParams(location.search).get('date');
    const fromUrl = parseKey(q);
    const t = todayJ();
    selJ = fromUrl && cmpJ(fromUrl, t) <= 0 ? fromUrl : { jy: t.jy, jm: t.jm, jd: t.jd };
    calJ = { jy: selJ.jy, jm: selJ.jm };

    const start = function () {
      loadDay(selJ);
      renderCal();
    };
    if (window.ChessUtils && ChessUtils.loadPieces) {
      ChessUtils.loadPieces().finally(start);
    } else start();

    el('dpPrevDay').addEventListener('click', function () { loadDay(addDaysJ(selJ, -1)); renderCal(); });
    el('dpNextDay').addEventListener('click', function () {
      if (cmpJ(selJ, todayJ()) >= 0) return;
      loadDay(addDaysJ(selJ, 1)); renderCal();
    });
    el('dpDateBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      const c = el('dpCal');
      c.hidden = !c.hidden;
      this.setAttribute('aria-expanded', String(!c.hidden));
      if (!c.hidden) renderCal();
    });
    document.addEventListener('click', function (e) {
      const c = el('dpCal');
      if (c && !c.hidden && !c.contains(e.target)) closeCal();
    });
    el('calPrev').addEventListener('click', function (e) {
      e.stopPropagation();
      calJ.jm--; if (calJ.jm < 1) { calJ.jm = 12; calJ.jy--; }
      renderCal();
    });
    el('calNext').addEventListener('click', function (e) {
      e.stopPropagation();
      const t2 = todayJ();
      if (calJ.jy === t2.jy && calJ.jm >= t2.jm) return;
      calJ.jm++; if (calJ.jm > 12) { calJ.jm = 1; calJ.jy++; }
      renderCal();
    });

    el('dpResetBtn').addEventListener('click', function () { resetDay(false); });
    el('dpRetryBtn').addEventListener('click', function () { resetDay(false); });
    el('dpShareBtn').addEventListener('click', sharePuzzle);
    el('dpAnalyzeBtn').addEventListener('click', sendToAnalysis);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
