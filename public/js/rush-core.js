/**
 * ⚡ ChessHub — هستهٔ منطق «پازل عجله‌ای» (بدون DOM — قابل تست در Node)
 * ------------------------------------------------------------
 * سه حالت مستقل: 3 دقیقه (180 ثانیه) / 5 دقیقه (300 ثانیه، پیش‌فرض) / بقا (سه خطا = پایان)
 * • تایمر دقیقاً با start() آغاز می‌شود (مبتنی بر timestamp؛ نه شروع صفحه)
 * • توقف/ادامهٔ تایمر + ذخیرهٔ جلسه (serialize/restore) — ترک صفحه بازی را نگه می‌دارد
 * • اشتباه: ثبت ❌ + ریتینگ همان پازل در تاریخچه، سپس پازل بعدی — در حالت‌های
 *   زمان‌دار هیچ محدودیت اشتباهی نیست؛ فقط در «بقا» خطای سوم بازی را تمام می‌کند.
 * • امتیاز دور = تعداد پازل‌هایی که «کامل» حل شده‌اند (ریتینگ پازل جدا است).
 * • رکورد هر حالت کلید جداگانه: best3min / best5min / bestSurvival — هیچ‌گاه
 *   امتیاز پایین‌تر رکورد قبلی را بازنویسی نمی‌کند؛ دادهٔ ساختگی ساخته نمی‌شود.
 * • پازل‌های نامعتبر پیش از شروع فیلتر می‌شوند و در یک دور تکرار نمی‌شوند.
 * لایهٔ DOM در js/rush.js است؛ این فایل فقط منطق خالص دارد.
 */
(function (root) {
  'use strict';

  const MODES = {
    '3min': { id: '3min', label: '3 دقیقه', seconds: 180, strikes: false, desc: '180 ثانیه وقت داری؛ هر تعداد اشتباه آزاد است — فقط سرعت مهم است.' },
    '5min': { id: '5min', label: '5 دقیقه', seconds: 300, strikes: false, desc: '300 ثانیه وقت داری؛ انتخاب پیش‌فرض — تعادل سرعت و دقت.' },
    survival: { id: 'survival', label: 'بی‌نهایت', seconds: 0, strikes: true, maxStrikes: 3, desc: 'بدون تایمر؛ با سومین اشتباه بازی فوراً تمام می‌شود.' },
  };
  const DEFAULT_MODE = '5min';
  const MAX_HINTS_PER_RUN = 3; // هر دور فقط ۳ راهنمایی
  const RECORD_KEY = 'chesshub_rush_records_v2';
  const SESSION_KEY = 'chesshub_rush_session_v1'; // جلسهٔ در جریان — برای توقف/ادامه بین صفحات
  const RECORD_FIELDS = { '3min': 'best3min', '5min': 'best5min', survival: 'bestSurvival' };
  const opposite = (c) => (c === 'w' ? 'b' : 'w');

  function shuffle(arr, rand) {
    const a = arr.slice();
    const rnd = rand || Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- اعتبارسنجی پازل (قبل از ورود به بازی) ---------- */
  function validatePuzzle(p, Chess) {
    if (!p || typeof p !== 'object') return false;
    if (typeof p.fen !== 'string' || !Array.isArray(p.moves) || p.moves.length < 2 || p.moves.length % 2 !== 0) return false;
    if (!['white', 'black'].includes(p.userColor)) return false;
    if (p.rating != null && typeof p.rating !== 'number') return false;
    let g;
    try {
      g = new Chess(p.fen);
    } catch (e) {
      return false;
    }
    if (!g.load || !g.load(p.fen)) return false;
    const userSide = p.userColor === 'white' ? 'w' : 'b';
    if (g.turn() !== opposite(userSide)) return false; // حرکت اول با حریف است
    for (const uci of p.moves) {
      if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return false;
      const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
      if (!mv) return false; // حرکت غیرقانونی → پازل خراب
    }
    if (g.turn() !== opposite(userSide)) return false; // آخرین حرکت باید با کاربر تمام شده باشد
    return true;
  }

  function filterValid(list, Chess) {
    return (Array.isArray(list) ? list : []).filter((p) => validatePuzzle(p, Chess));
  }

  /* ---------- رکوردها (ذخیره‌ساز تزریقی — مرورگر: localStorage / تست: حافظه) ----------
     هر بار از حافظه خوانده می‌شود تا چند بازی هم‌زمان روی هم بازنویسی نکنند. */
  function readRecords(storage) {
    try {
      const raw = storage.get(RECORD_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }
  function writeField(storage, field, value) {
    const recs = readRecords(storage);
    recs[field] = value;
    try {
      storage.set(RECORD_KEY, JSON.stringify(recs));
    } catch (e) {}
  }
  function dayStamp(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function bestAll(records, mode) {
    const r = records[RECORD_FIELDS[mode]];
    return r && typeof r.score === 'number' ? r : null;
  }
  function bestToday(records, mode, nowTs) {
    const r = bestAll(records, mode);
    return r && r.at === dayStamp(nowTs) ? r : null;
  }

  /* ---------- ماشین حالت بازی ---------- */
  function createGame(opts) {
    const Chess = opts.Chess;
    if (!Chess) throw new Error('RushCore.createGame: Chess لازم است');
    const mode = MODES[opts.mode] ? opts.mode : DEFAULT_MODE;
    const cfg = MODES[mode];
    const now = opts.now || Date.now;
    const storage = opts.storage || {
      get: () => null,
      set: () => {},
    };
    // preValidated: داده از قبل (مثلاً در زمان ساخت فایل داده) اعتبارسنجی شده — پرش از فیلتر سنگین
    const valid = opts.preValidated
      ? (Array.isArray(opts.puzzles) ? opts.puzzles : [])
      : filterValid(opts.puzzles, Chess);

    const G = {
      mode,
      cfg,
      status: 'idle',
      overReason: null,
      solved: 0,
      mistakes: 0,
      streak: 0,
      history: [], // {ok: true|false, rating: number|null}
      strikesUsed: 0,
      hintsUsed: 0, // راهنمایی: حداکثر ۳ بار در هر دور
      current: null,
      currentFen: null,
      step: 0,
      userColor: 'w',
      validCount: valid.length,
      error: valid.length === 0 ? 'هیچ پازل معتبری در داده موجود نیست' : null,

      bestAll: () => bestAll(readRecords(storage), mode),
      bestToday: () => bestToday(readRecords(storage), mode, now()),

      start() {
        if (this.error) return false;
        this.status = 'running';
        this.overReason = null;
        this.solved = 0;
        this.mistakes = 0;
        this.streak = 0;
        this.history = [];
        this.strikesUsed = 0;
        this.startedAt = now();
        this.elapsedFinalSec = 0;
        this.recordThisRun = false;
        const prevField = RECORD_FIELDS[mode];
        const prev0 = readRecords(storage)[prevField];
        this.prevBestAtStart = prev0 && typeof prev0.score === 'number' ? prev0.score : null;
        this.queue = shuffle(valid, opts.rand);
        this._loadNext();
        return true;
      },

      _loadNext() {
        if (!this.queue.length) this.queue = shuffle(valid, opts.rand); // دور تازه — بدون تکرار تا اتمام
        const p = this.queue.shift();
        this.current = p;
        this.userColor = p.userColor === 'white' ? 'w' : 'b';
        this.game = new Chess(p.fen);
        this.game.load(p.fen);
        this.step = 0;
        this._apply(p.moves[0]); // حرکت اول حریف
        return this.current;
      },

      _apply(uci) {
        this.game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
        this.step += 1;
        this.currentFen = this.game.fen();
        return uci;
      },

      /* تایمر — فقط پس از start() جاری است؛ با pause() زمان مکث به تایمر اضافه نمی‌شود
         (ترک صفحه → مکث خودکار؛ بازگشت → ادامه از همان ثانیه) */
      pausedTotalMs: 0,
      pausedAt: null,
      pause() {
        if (this.status === 'running' && cfg.seconds > 0 && this.pausedAt == null) this.pausedAt = now();
      },
      resume() {
        if (this.status === 'running' && this.pausedAt != null) {
          this.pausedTotalMs += now() - this.pausedAt;
          this.pausedAt = null;
        }
      },
      pausedMs() {
        return this.pausedTotalMs + (this.pausedAt != null ? now() - this.pausedAt : 0);
      },
      elapsedSec() {
        if (this.status === 'idle') return 0;
        if (this.status === 'over' && cfg.seconds > 0) return this.elapsedFinalSec;
        return Math.floor((now() - this.startedAt - this.pausedMs()) / 1000);
      },
      timeLeftSec() {
        if (cfg.seconds === 0) return null; // بقا: بدون تایمر
        if (this.status === 'idle') return cfg.seconds;
        return Math.max(0, cfg.seconds - this.elapsedSec());
      },
      strikesLeft() {
        return cfg.strikes ? Math.max(0, cfg.maxStrikes - this.strikesUsed) : null;
      },

      tick() {
        if (this.status !== 'running' || this.pausedAt != null) return false;
        if (cfg.seconds > 0 && now() - this.startedAt >= cfg.seconds * 1000) {
          this._end('time');
          return true;
        }
        return false;
      },

      attempt(from, to) {
        if (this.status !== 'running' || !this.current) return { accepted: false };
        const expected = this.current.moves[this.step];
        if (from !== expected.slice(0, 2) || to !== expected.slice(2, 4)) {
          return this._wrong();
        }
        this._apply(expected);
        if (this.step < this.current.moves.length) {
          this._apply(this.current.moves[this.step]); // پاس اجباری حریف — خودکار
        }
        if (this.step >= this.current.moves.length) {
          this._solved();
          return { accepted: true, ok: true, solved: true };
        }
        return { accepted: true, ok: true, solved: false };
      },

      _wrong() {
        this.mistakes += 1;
        this.streak = 0;
        this.history.push({ ok: false, rating: typeof this.current.rating === 'number' ? this.current.rating : null });
        let gameOver = false;
        if (cfg.strikes) {
          this.strikesUsed += 1;
          if (this.strikesUsed >= cfg.maxStrikes) {
            this._end('strikes');
            gameOver = true;
            return { accepted: true, ok: false, gameOver };
          }
        }
        this._loadNext();
        return { accepted: true, ok: false, gameOver };
      },

      _solved() {
        this.solved += 1;
        this.streak += 1;
        this.history.push({ ok: true, rating: typeof this.current.rating === 'number' ? this.current.rating : null });
        const field = RECORD_FIELDS[mode];
        const prev = readRecords(storage)[field];
        if (!prev || this.solved > prev.score) {
          writeField(storage, field, { score: this.solved, at: dayStamp(now()) });
          this.recordThisRun = true;
        }
        if (this.status === 'running') this._loadNext();
      },

      _end(reason) {
        if (cfg.seconds > 0) this.elapsedFinalSec = Math.min(cfg.seconds, Math.floor((now() - this.startedAt) / 1000));
        this.status = 'over';
        this.overReason = reason;
        this.queue = [];
        const field = RECORD_FIELDS[mode];
        // بهترین «قبلی» = رکورد پیش از آغاز همین دور (رکوردِ همین دور نباید «قبلی» دیده شود)
        this.overPrevBest = this.prevBestAtStart;
        this.isRecord = this.solved > 0 && (this.prevBestAtStart == null || this.solved > this.prevBestAtStart);
        if (this.isRecord && this.recordThisRun !== true) {
          writeField(storage, field, { score: this.solved, at: dayStamp(now()) });
          this.recordThisRun = true;
        }
      },

      /* راهنمایی — هر دور حداکثر ۳ بار؛ خروجی false یعنی اعتبار تمام شده */
      useHint() {
        if (this.hintsUsed >= MAX_HINTS_PER_RUN) return false;
        this.hintsUsed++;
        return true;
      },
      hintsLeft() {
        return Math.max(0, MAX_HINTS_PER_RUN - this.hintsUsed);
      },

      /* ذخیرهٔ جلسهٔ در جریان — پس از بازگشت، همان پازل و همان زمان ادامه می‌یابد */
      serialize() {
        if (this.pausedAt != null) this.resume(); // زمان مکث تا این لحظه قطعی شود
        const idxOf = (p) => valid.indexOf(p);
        return {
          v: 1,
          mode,
          status: this.status,
          solved: this.solved,
          mistakes: this.mistakes,
          streak: this.streak,
          strikesUsed: this.strikesUsed,
          hintsUsed: this.hintsUsed || 0,
          history: this.history,
          startedAt: this.startedAt,
          elapsedFinalSec: this.elapsedFinalSec || 0,
          prevBestAtStart: this.prevBestAtStart,
          recordThisRun: this.recordThisRun,
          elapsedAtSave: this.elapsedSec(),
          currentIdx: this.current ? idxOf(this.current) : -1,
          step: this.step,
          queueIdxs: (this.queue || []).map(idxOf).filter((i) => i >= 0),
        };
      },

      restore(snap) {
        if (!snap || snap.v !== 1 || snap.status !== 'running' || snap.mode !== mode) return false;
        if (!Array.isArray(snap.history) || !valid[snap.currentIdx]) return false;
        this.status = 'running';
        this.overReason = null;
        this.solved = snap.solved | 0;
        this.mistakes = snap.mistakes | 0;
        this.streak = snap.streak | 0;
        this.strikesUsed = snap.strikesUsed | 0;
        this.hintsUsed = snap.hintsUsed | 0;
        this.history = snap.history;
        this.startedAt = snap.startedAt || now();
        this.elapsedFinalSec = snap.elapsedFinalSec || 0;
        this.prevBestAtStart = snap.prevBestAtStart != null ? snap.prevBestAtStart : null;
        this.recordThisRun = !!snap.recordThisRun;
        this.queue = (snap.queueIdxs || []).filter((i) => valid[i]).map((i) => valid[i]);
        this.current = valid[snap.currentIdx];
        this.userColor = this.current.userColor === 'white' ? 'w' : 'b';
        this.game = new Chess(this.current.fen);
        this.game.load(this.current.fen);
        this.step = 0;
        for (let i = 0; i < snap.step; i++) this._apply(this.current.moves[i]); // بازپخش حرکت‌های انجام‌شده
        this.pausedTotalMs = 0;
        this.pausedAt = null;
        if (cfg.seconds > 0) {
          // تایمر از همان ثانیهٔ خروج ادامه می‌یابد (مکث بین صفحات حساب نمی‌شود)
          this.startedAt = now() - (snap.elapsedAtSave | 0) * 1000;
        }
        return true;
      },

      summary() {
        return {
          mode,
          modeLabel: cfg.label,
          reason: this.overReason,
          solved: this.solved,
          mistakes: this.mistakes,
          elapsedSec: cfg.seconds > 0 ? this.elapsedSec() : null,
          bestAll: this.overPrevBest != null ? this.overPrevBest : null, // رکورد قبلی همان حالت
          bestTodayScore: (() => {
            const t = bestToday(readRecords(storage), mode, now());
            return t ? t.score : null;
          })(),
          isRecord: !!this.isRecord,
        };
      },
    };
    return G;
  }

  const RushCore = { MODES, DEFAULT_MODE, MAX_HINTS_PER_RUN, RECORD_KEY, SESSION_KEY, RECORD_FIELDS, validatePuzzle, filterValid, shuffle, createGame, dayStamp };
  root.RushCore = RushCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = RushCore; // تست Node
})(typeof window !== 'undefined' ? window : globalThis);
