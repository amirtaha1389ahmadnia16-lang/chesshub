/**
 * ⚡ ChessHub — رابط «پازل عجله‌ای» (لایهٔ DOM)
 * منطق خالص در js/rush-core.js است (قابل تست بدون مرورگر).
 * • انتخاب حالت بازی را شروع نمی‌کند؛ فقط دکمهٔ «شروع بازی»
 * • پیش‌فرض: 5 دقیقه — تایمر دقیقاً با شروع بازی آغاز می‌شود
 * • تاریخچهٔ نتایج: تیک سبز / ضربدر قرمز + ریتینگ همان پازل
 * • رکورد جدا: best3min / best5min / bestSurvival (localStorage — مهمان)
 * • جلسهٔ زنده: ترک صفحه → مکث خودکار تایمر + ذخیرهٔ جلسه؛ بازگشت → ادامهٔ
 *   همان پازل و همان ثانیه (localStorage — RushCore.SESSION_KEY)
 */
(function () {
  'use strict';

  const Core = window.RushCore;
  const S = {
    board: null,
    G: null,           // نمونهٔ هستهٔ بازی
    mode: Core.DEFAULT_MODE,
    interval: null,
    serverRecords: null, // رکورد سروری کاربر واردشده (null = مهمان)
  };

  /* رکورد سروری — فقط حساب‌های ثبت‌نام‌شده؛ مهمان رکوردی روی سرور ثبت نمی‌کند */
  function loadServerRecords() {
    if (!(typeof window.ChessHubHasSession === 'function' && window.ChessHubHasSession())) return; // مهمان
    fetch('/api/rush/records', { cache: 'no-store', headers: window.ChessHubSessionToken && window.ChessHubSessionToken() ? { 'x-session-token': window.ChessHubSessionToken() } : {} })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        S.serverRecords = j && j.data ? j.data.records || {} : null;
        renderBestChip();
      })
      .catch(() => {});
  }

  function pushServerRecord(score) {
    if (!S.serverRecords) return Promise.resolve(); // مهمان — فقط دستگاه خودش
    return fetch('/api/rush/records', {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, (window.ChessHubSessionToken && window.ChessHubSessionToken()) ? { 'x-session-token': window.ChessHubSessionToken() } : {}),
      body: JSON.stringify({ mode: S.mode, score: score }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && j.data) {
          S.serverRecords = j.data.records || {};
          renderBestChip();
        }
      })
      .catch(() => {});
  }

  /* ---------- جلسهٔ زنده (توقف/ادامه بین صفحات) ---------- */
  function saveSession(pause) {
    if (!S.G || S.G.status !== 'running') return;
    try {
      if (pause) S.G.pause();
      localStorage.setItem(Core.SESSION_KEY, JSON.stringify(S.G.serialize()));
    } catch (e) {}
  }
  function clearSession() {
    try { localStorage.removeItem(Core.SESSION_KEY); } catch (e) {}
  }
  function restoreSession() {
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(Core.SESSION_KEY) || 'null'); } catch (e) { snap = null; }
    if (!snap || snap.status !== 'running') return false;
    const G = makeGame(snap.mode);
    if (!G.restore(snap)) { clearSession(); return false; }
    S.G = G;
    S.mode = snap.mode;
    el('rushStart').hidden = true;
    el('rushEnd').hidden = true;
    el('rushStatsBar').hidden = false;
    selectMode(snap.mode);
    renderPuzzle();
    renderHistory();
    renderHintCount();
    startLoop();
    G.resume(); // ادامهٔ تایمر از همان ثانیهٔ خروج
    updateActions();
    message('info', 'بازی قبلی ادامه یافت — تایمر از لحظهٔ خروج متوقف مانده بود');
    return true;
  }
  function startLoop() {
    if (S.interval) clearInterval(S.interval);
    S.interval = setInterval(() => {
      if (!S.G || S.G.status !== 'running') return;
      if (S.G.tick()) {
        clearSession();
        showResult();
        return;
      }
      renderStats();
    }, 250);
  }

  /* دکمه‌های بخش: وسط بازی فقط راهنمایی + انصراف؛ بیرون بازی انتخاب حالت + پازل روز */
  function updateActions() {
    const inGame = !!(S.G && S.G.status === 'running');
    const hint = el('rushHintBtn');
    if (hint) hint.hidden = !inGame;
    const hintWrap = document.querySelector('.rh-hint-wrap');
    if (hintWrap) hintWrap.hidden = !inGame;
    const abort = el('rushAbortBtn');
    if (abort) abort.hidden = !inGame;
    const open = el('rushOpenBtn');
    if (open) open.hidden = inGame;
    const daily = el('rushDailyLink');
    if (daily) daily.hidden = inGame;
  }

  function el(id) {
    return document.getElementById(id);
  }
  const toFa = (v) => (window.ChessUtils ? ChessUtils.toFa(v) : String(v));

  function formatTime(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return toFa(m + ':' + String(s).padStart(2, '0'));
  }

  function message(kind, text) {
    const m = el('rushMessage');
    if (!m) return;
    m.className = 'dp-message ' + kind;
    m.innerHTML = text;
  }

  /* ---------- انتخاب حالت (بدون شروع بازی) ---------- */
  function selectMode(mode) {
    if (!Core.MODES[mode]) return;
    S.mode = mode;
    document.querySelectorAll('#rushModes .mode-btn').forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    renderBestChip();
  }

  /* بهترین رکورد همین بخش (حالت انتخاب‌شده) — ردیف اول کادر اطلاعات، فقط دادهٔ واقعی */
  function renderBestChip() {
    const chip = el('rushBestTop');
    if (!chip) return;
    const mode = S.mode;
    // کاربر واردشده → رکورد سروری (دیتای ماندگار)؛ مهمان → بهترین رکورد همین دستگاه
    if (S.serverRecords) {
      const sv = S.serverRecords[mode];
      chip.innerHTML =
        '<i class="fas fa-trophy"></i> بهترین رکورد ' + Core.MODES[mode].label + ': ' +
        (sv ? toFa(sv) + ' پازل' : '—');
      return;
    }
    const probe = makeGame(mode);
    const all = probe.bestAll();
    chip.innerHTML =
      '<i class="fas fa-trophy"></i> بهترین رکورد ' + Core.MODES[mode].label + ': ' +
      (all ? toFa(all.score) + ' پازل' : '—');
  }

  function makeGame(mode) {
    return Core.createGame({
      Chess: window.Chess,
      puzzles: window.PUZZLES_RUSH || [],
      preValidated: true, // دادهٔ puzzles-rush.js از مخزن لایچس — در زمان ساخت اعتبارسنجی شده
      mode,
      storage: {
        get: (k) => localStorage.getItem(k),
        set: (k, v) => localStorage.setItem(k, v),
      },
    });
  }

  /* ---------- رندر ---------- */
  function renderStats() {
    const G = S.G;
    const solved = el('rushSolved');
    if (solved) solved.innerHTML = '<i class="fas fa-check-circle"></i> ' + toFa(G.solved);
    const mistakes = el('rushMistakes');
    if (mistakes) mistakes.innerHTML = '<i class="fas fa-times-circle"></i> خطا: ' + toFa(G.mistakes);
    const timer = el('rushTimer');
    if (timer) {
      if (G.cfg.seconds === 0) timer.innerHTML = '<i class="fas fa-infinity"></i> بدون تایمر';
      else timer.innerHTML = '<i class="far fa-clock"></i> ' + formatTime(Math.max(0, G.timeLeftSec()));
    }
    const lives = el('rushLives');
    if (lives) {
      if (G.cfg.strikes) {
        lives.hidden = false;
        const left = G.strikesLeft();
        lives.innerHTML =
          '<i class="fas fa-heart-crack"></i> فرصت: ' +
          Array.from({ length: Core.MODES.survival.maxStrikes }, (_, i) =>
            '<i class="fa-solid fa-heart ' + (i < left ? 'rh-heart-on' : 'rh-heart-off') + '"></i>'
          ).join('');
      } else {
        lives.hidden = true;
      }
    }
  }

  function renderPuzzle() {
    const G = S.G;
    if (!G.current) return;
    const rating = el('rushRating');
    if (rating)
      rating.innerHTML = '<i class="fas fa-gauge-high"></i> امتیاز ' + (typeof G.current.rating === 'number' ? toFa(G.current.rating) : '—');
    const themes = el('rushThemes');
    if (themes) themes.innerHTML = '<i class="fas fa-tags"></i> ' + (G.current.themes || []).join('، ');
    S.board.build();
    turnMessage();
    renderStats();
  }

  function turnMessage() {
    const m = el('rushMessage');
    if (!m) return;
    m.className = 'dp-message turn';
    m.innerHTML = '<i class="fas fa-chess-pawn"></i> نوبت با شماست';
  }

  function renderHistory() {
    const box = el('rushHistory');
    if (!box) return;
    const h = S.G.history;
    if (!h.length) {
      box.innerHTML = '<span class="rh-empty">هنوز نتیجه‌ای ثبت نشده — با اولین پازل، نشان‌ها اینجا می‌آیند.</span>';
      return;
    }
    box.innerHTML = h
      .map((x) => {
        const icon = x.ok ? '<i class="fas fa-check rh-ok"></i>' : '<i class="fas fa-xmark rh-err"></i>';
        const rating = x.rating != null ? toFa(x.rating) : '—';
        return '<span class="rh-badge ' + (x.ok ? 'is-ok' : 'is-err') + '">' + icon + '<small>' + rating + '</small></span>';
      })
      .join('');
    box.scrollTop = box.scrollHeight;
  }

  /* ---------- شروع / پایان ---------- */
  /* ---------- بارگذاری تنبل دادهٔ ۲۰ هزار پازل (≈۸۵۰KB فشرده) ----------
     قبلاً ۴MB خام همراه خود صفحه لود می‌شد؛ حالا بعد از نمایش صفحه (در زمان بیکاری) یا هنگام شروع بازی. */
  let dataPromise = null;
  function loadPuzzleData() {
    if (window.PUZZLES_RUSH) return Promise.resolve();
    if (!dataPromise) {
      dataPromise = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = '/data/puzzles-rush.js?v=2.0';
        sc.onload = () => resolve();
        sc.onerror = () => { dataPromise = null; reject(new Error('puzzle-data')); };
        document.head.appendChild(sc);
      });
    }
    return dataPromise;
  }

  function startGame() {
    const btn = el('rushStartBtn');
    if (btn) btn.disabled = true;
    loadPuzzleData()
      .then(doStartGame)
      .catch(() => message('error', 'بارگذاری پازل‌ها ناموفق بود؛ اتصال اینترنت را بررسی کن و دوباره بزن'))
      .finally(() => { if (btn) btn.disabled = false; });
  }

  function doStartGame() {
    const G = makeGame(S.mode);
    clearSession();
    if (!G.start()) {
      message('error', G.error || 'پازل معتبری برای شروع بازی وجود ندارد');
      return;
    }
    S.G = G;
    el('rushStart').hidden = true;
    el('rushEnd').hidden = true;
    el('rushStatsBar').hidden = false;
    renderPuzzle();
    renderHistory();
    renderHintCount();
    startLoop();
    updateActions();
    saveSession(false);
  }

  function stopLoop() {
    if (S.interval) {
      clearInterval(S.interval);
      S.interval = null;
    }
  }

  function showResult() {
    stopLoop();
    clearSession();
    const G = S.G;
    const sum = G.summary();
    const end = el('rushEnd');
    const rows = [];
    rows.push('<h3><i class="fas fa-flag-checkered"></i> پایان بازی — حالت ' + sum.modeLabel + '</h3>');
    rows.push('<div class="rush-end-score"><i class="fas fa-check-circle"></i> ' + toFa(sum.solved) + '<small>پازل کامل حل‌شده</small></div>');
    rows.push('<p><i class="fas fa-times-circle"></i> پاسخ اشتباه: ' + toFa(sum.mistakes) + '</p>');
    if (sum.elapsedSec != null) rows.push('<p><i class="far fa-clock"></i> زمان سپری‌شده: ' + formatTime(sum.elapsedSec) + '</p>');
    rows.push(
      '<p><i class="fas fa-trophy"></i> بهترین رکورد قبلی این حالت: ' +
        (sum.bestAll != null ? toFa(sum.bestAll) + ' پازل' : '—') +
        '</p>'
    );
    if (G.cfg.strikes) rows.push('<p><i class="fas fa-heart-crack"></i> ' + (sum.reason === 'strikes' ? 'سومین خطا — بازی تمام شد.' : 'بازی تمام شد.') + '</p>');
    if (sum.isRecord) rows.push('<p class="rush-record-flag">🏆 رکورد جدید این حالت ثبت شد!</p>');
    rows.push('<button type="button" class="rush-start-btn" id="rushAgainBtn"><i class="fas fa-rotate-right"></i> بازی دوباره</button>');
    rows.push('<button type="button" class="dp-btn rush-back-btn" id="rushBackBtn"><i class="fas fa-list"></i> بازگشت به انتخاب حالت‌ها</button>');
    end.innerHTML = '<div class="rush-end-card">' + rows.join('') + '</div>';
    el('rushStatsBar').hidden = true;
    // رکورد بهتر این دور → جایگزینی روی دیتای سروری (فقط عدد بهتر می‌نشیند)
    if (G.recordThisRun && G.solved > 0) pushServerRecord(G.solved);
    end.hidden = false;
    renderHintCount();
    updateActions();
    message('info', 'دور تمام شد — می‌توانی دوباره بازی کنی');
    const again = el('rushAgainBtn');
    if (again) again.addEventListener('click', startGame);
    const back = el('rushBackBtn');
    if (back)
      back.addEventListener('click', () => {
        el('rushEnd').hidden = true;
        el('rushStart').hidden = false;
        S.G = null;
        selectMode(S.mode);
        updateActions();
        message('info', 'حالت را انتخاب کن و «شروع بازی» را بزن');
      });
  }

  /* ---------- حرکت کاربر ---------- */
  function onAttempt(from, to) {
    const G = S.G;
    if (!G || G.status !== 'running') return false;
    S.board.drawArrows([]); // فلش راهنمایی با حرکت کاربر پاک می‌شود
    const res = G.attempt(from, to);
    if (!res.accepted) return false;
    saveSession(false);
    renderHistory();
    renderStats();
    if (res.gameOver) {
      showResult();
      return true;
    }
    if (res.solved) {
      const combo = G.streak >= 2 ? ' — 🔥 کامبو ×' + toFa(G.streak) : '';
      message('success', 'پازل ' + toFa(G.solved) + ' کامل حل شد!' + combo + ' پازل بعدی…');
      renderBestChip(); // رکورد همین بخش همین‌جا تازه می‌شود
    } else if (!res.ok) {
      message(
        'error',
        G.cfg.strikes && G.strikesLeft() === 1
          ? 'اشتباه بود — <b>آخرین فرصت!</b> پازل بعدی آمد.'
          : 'اشتباه بود — پازل بعدی آمد. (جان کم نشد)'
      );
    } else {
      message('info', 'درست بود — ادامهٔ راه‌حل…');
    }
    renderPuzzle();
    return true;
  }

  /* ---------- راهنمایی — حداکثر ۳ بار در هر دور، با شمارندهٔ کوچک روی دکمه ---------- */
  function renderHintCount() {
    const cnt = el('rushHintCount');
    if (!cnt) return;
    const left = S.G ? S.G.hintsLeft() : Core.MAX_HINTS_PER_RUN != null ? Core.MAX_HINTS_PER_RUN : 3;
    cnt.textContent = toFa(left);
    cnt.classList.toggle('is-empty', left === 0);
    const btn = el('rushHintBtn');
    if (btn) btn.classList.toggle('rh-hint-out', left === 0);
  }

  function hint() {
    const G = S.G;
    if (!G || G.status !== 'running' || !G.current) return;
    if (!G.useHint()) {
      message('error', 'راهنمایی این دور تمام شد — فقط خودت!');
      renderHintCount();
      return;
    }
    const expected = G.current.moves[G.step];
    if (!expected) return;
    S.board.drawArrows([{ from: expected.slice(0, 2), to: expected.slice(2, 4), color: 'rgba(0, 48, 136, 0.9)' }]);
    message('info', 'مهرهٔ درست با <b>فلش آبی</b> نشان داده شد — ' + toFa(G.hintsLeft()) + ' راهنمایی باقی مانده');
    renderHintCount();
    saveSession(false);
  }

  /* ---------- نصب ---------- */
  function mount() {
    if (!el('rushBoard') || typeof Chess === 'undefined' || typeof ChessBoardUI === 'undefined' || !Core) return;

    S.board = ChessBoardUI.create({
      boardEl: el('rushBoard'),
      arrowsEl: el('rushArrows'),
      getGame: () => (S.G && S.G.game ? S.G.game : null),
      canMove: () => S.G && S.G.status === 'running' && S.G.game.turn() === S.G.userColor,
      userColor: () => (S.G ? S.G.userColor : 'w'),
      onAttempt: onAttempt,
    });
    S.board.build();
    if (window.ChessUtils) ChessUtils.loadPieces().then(() => S.board.render({}));

    document.querySelectorAll('#rushModes .mode-btn').forEach((b) =>
      b.addEventListener('click', () => selectMode(b.dataset.mode))
    );
    el('rushStartBtn').addEventListener('click', startGame);
    el('rushOpenBtn').addEventListener('click', () => {
      el('rushEnd').hidden = true;
      el('rushStart').hidden = false;
      message('info', 'حالت را انتخاب کن و «شروع بازی» را بزن');
    });
    // انصراف وسط بازی: پایان دور و بازگشت به انتخاب حالت
    el('rushAbortBtn').addEventListener('click', () => {
      stopLoop();
      clearSession();
      S.G = null;
      el('rushStatsBar').hidden = true;
      el('rushStart').hidden = false;
      selectMode(S.mode);
      renderHintCount();
      updateActions();
      message('info', 'دور لغو شد — حالت را انتخاب کن و «شروع بازی» را بزن');
    });
    el('rushHintBtn').addEventListener('click', hint);

    // ترک صفحه / رفتن به تب دیگر → مکث تایمر + ذخیرهٔ جلسه؛ بازگشت → ادامه
    document.addEventListener('visibilitychange', () => {
      if (!S.G || S.G.status !== 'running') return;
      if (document.hidden) saveSession(true);
      else { S.G.resume(); renderStats(); }
    });
    window.addEventListener('pagehide', () => saveSession(true));
    window.addEventListener('beforeunload', () => saveSession(true));

    // پیش‌گزینش حالت از لینک (/rush?mode=3min|5min|survival) — شروع نمی‌کند
    const urlMode = new URLSearchParams(location.search).get('mode');
    selectMode(urlMode && Core.MODES[urlMode] ? urlMode : Core.DEFAULT_MODE);
    // اگر دورِ نیمه‌کاره‌ای از قبل مانده، دادهٔ پازل‌ها لود و ادامه داده می‌شود؛ وگرنه در زمان بیکاری پیش‌بارگذاری می‌شود
  (function () {
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(Core.SESSION_KEY) || 'null'); } catch (e) { snap = null; }
    if (snap && snap.status === 'running') {
      loadPuzzleData().then(restoreSession).catch(() => {});
    } else {
      const warm = () => loadPuzzleData().catch(() => {});
      if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 4000 });
      else setTimeout(warm, 2000);
    }
  })();
    loadServerRecords();
    updateActions();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
