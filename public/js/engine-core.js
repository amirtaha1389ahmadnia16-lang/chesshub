/* ============================================================
   ♛ ChessHub — هسته‌ی مشترک انجین Stockfish (Worker Singleton)
   ------------------------------------------------------------
   همه‌ی صفحاتی که به انجین نیاز دارند از همین یک Worker
   مشترک استفاده می‌کنند (بازی با بات، آنلاین، مرور بازی).
   صف درخواست + سگ‌منت‌گارد + امتیاز + خط اصلی (PV)

   API:
     ChessEngine.init()
     ChessEngine.ask(fen, {depth, movetime, skill, multiPV}) → Promise
         خروجی: { move:{from,to,promotion}|null,
                  score:{type:'cp'|'mate',value}|null,   ← از دید نوبت‌دار
                  pv:[uci...], bestUci }
     ChessEngine.stream(fen, opts, onUpdate, onDone) → {stop()}
         تحلیل بی‌نهایت (go infinite) با به‌روزرسانی لحظه‌ای خطوط MultiPV
         onUpdate({depth, lines:{1:{score,pv},2:...}, score, pv})
     ChessEngine.isAvailable() / isReady()
     ChessEngine.cpOf(score)        ← تبدیل به سانتی‌پیاده (مات هم لحاظ می‌شود)
     ChessEngine.onReady(cb)
     ChessEngine.flush()
   ============================================================ */
(function () {
  "use strict";

  let worker = null;
  let ready = false;
  let available = false;
  let announced = false;
  let engineKind = "none";   // stored | local | none
  let engineLabel = "";      // نام انجین برای نمایش
  let initStarted = false;
  const readyCbs = [];
  const queue = [];
  let busy = false;
  let currentSkill = null;
  let currentMultiPV = null;
  let watchdog = null;

  function flush() {
    busy = false;
    clearTimeout(watchdog);
    while (queue.length) {
      const j = queue.shift();
      if (j && j.resolve) j.resolve({ move: null, score: null, pv: [], bestUci: null });
    }
  }

  // اتصال Worker به هسته + تأیید «uciok» در مهلت مشخص
  function adoptAndConfirm(w, kind, label, guardMs) {
    worker = w;
    ready = false;
    engineKind = kind;
    engineLabel = label || "";
    w.onmessage = function (e) {
      const line = typeof e.data === "string" ? e.data : (e.data && e.data.data) || "";
      handle(line);
    };
    w.onerror = function () {
      if (!available) {
        try { w.terminate(); } catch (err) {}
        worker = null;
      }
    };
    try { w.postMessage("uci"); } catch (err) {
      worker = null;
      return Promise.resolve(false);
    }
    return new Promise(function (resolve) {
      const t0 = Date.now();
      (function check() {
        if (available) { resolve(true); return; }
        if (!worker) { resolve(false); return; }
        if (Date.now() - t0 > guardMs) {
          try { worker.terminate(); } catch (err) {}
          worker = null;
          resolve(false);
          return;
        }
        setTimeout(check, 150);
      })();
    });
  }

  // انجین محلی همیشه‌در دسترس (فالبک نهایی)
  function fallbackLocal(guardMs) {
    if (typeof Worker === "undefined") return Promise.resolve(false);
    let w = null;
    try { w = new Worker("js/stockfish.js"); } catch (err) { return Promise.resolve(false); }
    return adoptAndConfirm(w, "local", "Stockfish داخلی (سبک)", guardMs || 8000);
  }

  // تلاش برای انجین ذخیره‌شده در IndexedDB
  function tryStored(usePatch, guardMs) {
    if (!window.EngineStore) return Promise.resolve(false);
    return window.EngineStore.createActiveWorker(usePatch).then(function (w) {
      if (!w) return false;
      const meta = window.EngineStore.meta(w._chEngineId);
      const label = meta ? meta.label + " (ذخیره‌شده)" : "انجین ذخیره‌شده";
      return adoptAndConfirm(w, "stored", label, guardMs || 12000);
    }).catch(function () { return false; });
  }

  function init() {
    if (initStarted || worker || typeof Worker === "undefined") return;
    initStarted = true;
    // 1) انجین ذخیره‌شده (IndexedDB) با مکانیزم hash
    // 2) همان با پچ نشانی wasm
    // 3) فالبک نهایی: انجین سبک محلی
    tryStored(false, 12000)
      .then(function (ok) { return ok ? true : tryStored(true, 12000); })
      .then(function (ok) { if (!ok) return fallbackLocal(8000); return true; })
      .then(function () {
        if (!available) flush();
        else pump();
      });
  }

  // پس از دانلود/فعال‌سازی انجین جدید در حین کار → ارتقای زنده
  document.addEventListener("engineStoreChanged", function () {
    if (engineKind === "stored") return; // هم‌اکنون انجین ذخیره‌شده فعال است
    if (busy || queue.length) return;    // وسط تحلیل جابجا نمی‌کنیم
    initStarted = false;
    ready = false;
    available = false;
    init();
  });

  function handle(line) {
    if (!line) return;
    if (line === "uciok") {
      ready = true;
      available = true;
      worker.postMessage("setoption name UCI_Chess960 value false");
      // انجین‌های ذخیره‌شده تک‌نخب هستند (Threads max 1)
      worker.postMessage("setoption name Threads value " + (engineKind === "stored" ? 1 : 2));
      worker.postMessage("setoption name Hash value 128");
      worker.postMessage("isready");
      if (!announced) {
        announced = true;
        readyCbs.splice(0).forEach(function (cb) {
          try { cb(); } catch (e) {}
        });
      }
      pump();
      return;
    }
    if (line.indexOf("info") === 0) {
      const job = queue[0];
      if (!job) return;
      const sm = line.match(/score (cp|mate) (-?\d+)/);
      if (sm) job.score = { type: sm[1], value: parseInt(sm[2], 10) };
      const pi = line.indexOf(" pv ");
      let pv = null;
      if (pi > 0) {
        pv = line
          .slice(pi + 4)
          .trim()
          .split(/\s+/)
          .filter(function (t) { return /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t); });
        if (pv.length) job.pv = pv;
      }
      // 🔴 خطوط MultiPV — هم در استریم و هم در ask() (برای انتخاب شخصیتی بات‌ها)
      const dm = line.match(/\bdepth (\d+)/);
      if (dm) job.lastDepth = parseInt(dm[1], 10);
      const mp = line.match(/\bmultipv (\d+)/);
      const idx = mp ? parseInt(mp[1], 10) : 1;
      if (!job.lines) job.lines = {};
      const prev = job.lines[idx] || {};
      job.lines[idx] = {
        multipv: idx,
        depth: job.lastDepth || prev.depth || 0,
        score: sm
          ? { type: sm[1], value: parseInt(sm[2], 10) }
          : prev.score || null,
        pv: pv && pv.length ? pv : prev.pv || [],
      };
      // 🔴 تحلیل استریمی: عمق + هر خط MultiPV به‌صورت زنده گزارش می‌شود
      if (job.streaming) {
        if (job.onUpdate) {
          try {
            job.onUpdate({
              depth: job.lastDepth || 0,
              lines: job.lines,
              score: job.score,
              pv: job.pv,
            });
          } catch (e) {}
        }
      }
      return;
    }
    if (line.indexOf("bestmove") === 0) {
      clearTimeout(watchdog);
      const job = queue.shift();
      busy = false;
      const bm = line.split(/\s+/)[1] || "";
      let move = null;
      if (bm && bm !== "(none)") {
        move = {
          from: bm.slice(0, 2),
          to: bm.slice(2, 4),
          promotion: bm.length === 5 ? bm[4] : null,
        };
      }
      if (job && job.resolve) {
        job.resolve({
          move: move,
          score: job.score || null,
          pv: job.pv || [],
          bestUci: move ? bm : null,
          depth: job.lastDepth || 0,
          lines: job.lines || null,
        });
      }
      pump();
    }
  }

  function pump() {
    if (busy || !queue.length || !ready) return;
    busy = true;
    const job = queue[0];
    if (job.skill !== currentSkill) {
      currentSkill = job.skill;
      worker.postMessage("setoption name Skill Level value " + currentSkill);
    }
    if (job.multiPV !== currentMultiPV) {
      currentMultiPV = job.multiPV;
      worker.postMessage("setoption name MultiPV value " + (currentMultiPV || 1));
    }
    worker.postMessage("stop");
    worker.postMessage("position fen " + job.fen);
    worker.postMessage(job.go);
    clearTimeout(watchdog);
    // ⏱ سگ‌منت‌گارد فقط برای تحلیل‌های زمان‌دار؛ تحلیل استریمی «بی‌نهایت» است
    // و نباید بعد از 8 ثانیه کشته شود — با stop() کاربر/ناوبری تمام می‌شود.
    if (job.streaming) return;
    watchdog = setTimeout(function () {
      const j = queue.shift();
      busy = false;
      if (j && j.resolve) j.resolve({ move: null, score: null, pv: [], bestUci: null });
      pump();
    }, (job.movetimeMs || 0) + 8000);
  }

  /* 🔧 v6.2 — اگر یک استریم بی‌نهایت (تحلیل زنده) در حال اجراست و درخواستِ
     «پرسش» (مرور بازی/بات/…) پشتش صف شده، استریم متوقف می‌شود تا صف جلو برود.
     رفع گیرِ همیشگی «انجین دارد بازی را تحلیل می‌کند…» در مرور بازی */
  function preemptStream() {
    try {
      if (busy && queue[0] && queue[0].streaming && worker) worker.postMessage("stop");
    } catch (e) {}
  }

  // fen ← موقعیت؛ opts: {movetime, depth, skill, multiPV}
  // در حال بوت شدن انجین، درخواست‌ها صف می‌شوند تا «uciok» برسد
  function ask(fen, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      init();
      preemptStream();
      if (typeof Worker === "undefined") {
        resolve({ move: null, score: null, pv: [], bestUci: null });
        return;
      }
      let go = "go";
      if (opts.depth) go += " depth " + opts.depth;
      if (opts.movetime) go += " movetime " + opts.movetime;
      if (!opts.depth && !opts.movetime) go += " depth 12";
      queue.push({
        fen: fen,
        go: go,
        skill: opts.skill == null ? 20 : opts.skill,
        multiPV: opts.multiPV || 1,
        resolve: resolve,
        score: null,
        pv: [],
        movetimeMs: opts.movetime || 0,
      });
      pump();
    });
  }

  // تحلیل استریمی بی‌نهایت — هرچه کاربر صبر کند عمق بالاتر می‌رود؛
  // هر خط MultiPV لحظه‌ای به onUpdate گزارش می‌شود. خروجی: {stop()}
  function stream(fen, opts, onUpdate, onDone) {
    opts = opts || {};
    const handle = { stopped: false, _job: null, stop: null };
    preemptStream(); // استریم جدید، استریم قبلی را جایگزین می‌کند
    handle.stop = function () {
      if (handle.stopped) return;
      handle.stopped = true;
      try { if (worker) worker.postMessage("stop"); } catch (e) {}
    };
    init();
    if (typeof Worker === "undefined") {
      if (onDone) onDone(null);
      return handle;
    }
    const job = {
      fen: fen,
      go: "go infinite",
      skill: opts.skill == null ? 20 : opts.skill,
      multiPV: opts.multiPV || 3,
      streaming: true,
      onUpdate: onUpdate || null,
      resolve: function (data) {
        if (onDone) onDone(data);
      },
      score: null,
      pv: [],
      movetimeMs: 0,
      lines: null,
      lastDepth: 0,
    };
    handle._job = job;
    queue.push(job);
    pump();
    return handle;
  }

  // امتیاز انجین (از دید نوبت‌دار) → سانتی‌پیاده؛ مات هم فاصله‌اش لحاظ می‌شود
  function cpOf(score) {
    if (!score) return 0;
    if (score.type === "cp") return Math.max(-12000, Math.min(12000, score.value));
    return score.value > 0
      ? 10000 - score.value * 100
      : -10000 + Math.abs(score.value) * 100;
  }

  window.ChessEngine = {
    init: init,
    ask: ask,
    stream: stream,
    cpOf: cpOf,
    flush: flush,
    isReady: function () { return ready; },
    isAvailable: function () { return available; },
    kind: function () { return engineKind; },
    label: function () { return engineLabel; },
    onReady: function (cb) {
      if (announced) cb();
      else readyCbs.push(cb);
    },
  };
})();
