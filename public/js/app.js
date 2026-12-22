/**
 * ChessHub 2.0 — نسخه اول: فرم → پیشرفت → گزارش → جزئیات بازی.
 * UI بدون کتابخانه؛ رندر DOM + رویدادها.
 */
import { fetchGames, ApiClientError } from './api.js';
import { EngineClient } from './engine-client.js';
import { AnalysisRunner } from './analysis-runner.js';
import { START_FEN, ANALYSIS_CONFIG } from './config.js';

const app = document.getElementById('app');
const client = new EngineClient();

const state = {
  phase: 'form', // form | fetching | analyzing | report | detail
  games: [],
  analyses: [],
  report: null,
  detailIdx: 0,
  ply: 0,
  progress: { donePlys: 0, totalPlys: 0 },
  currentGameIdx: 0,
  engineStatus: 'idle',
  engineVersion: '',
  engineError: null,
  fetchError: null,
  statsSummary: '',
};

const ERROR_FA = {
  PLATFORM_USER_NOT_FOUND: 'کاربری با این نام در این پلتفرم پیدا نشد. نام کاربری را بررسی کنید.',
  UPSTREAM_ERROR: 'دریافت اطلاعات از پلتفرم با خطا مواجه شد. کمی بعد دوباره تلاش کنید.',
  NO_ANALYZABLE_GAMES: 'بازی استاندارد قابل تحلیلی برای این کاربر پیدا نشد.',
  RATE_LIMITED: 'درخواست‌های بیش از حد. کمی بعد دوباره تلاش کنید.',
  VALIDATION_ERROR: 'نام کاربری معتبر نیست.',
  NETWORK_ERROR: 'ارتباط با سرور برقرار نشد. اینترنت خود را بررسی کنید.',
  INTERNAL_ERROR: 'خطای غیرمنتظره. بعداً تلاش کنید.',
};

const CLS_FA = { best: 'برترین', good: 'خوب', inaccuracy: 'نادقتی', mistake: 'اشتباه', blunder: 'اشتباه بزرگ' };
const RESULT_FA = { win: 'برد', loss: 'باخت', draw: 'مساوی' };
const PHASE_FA = { opening: 'گشایش', middlegame: 'وسط بازی', endgame: 'آخر بازی' };
const PLATFORM_FA = { chesscom: 'Chess.com', lichess: 'Lichess' };
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

const fa = (n, digits = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: digits });

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function render() {
  app.innerHTML = `${viewFor(state.phase)}
    ${state.statsSummary ? `<p class="app-stats-note muted">${esc(state.statsSummary)}</p>` : ''}`;
  wireEvents();
}

function viewFor(phase) {
  switch (phase) {
    case 'form':
      return formView();
    case 'fetching':
      return `<div class="center muted"><p>در حال دریافت بازی‌های اخیر از پلتفرم…</p></div>`;
    case 'analyzing':
      return progressView();
    case 'report':
      return reportView();
    case 'detail':
      return detailView();
    default:
      return '';
  }
}

/* ————— فرم ————— */
let selectedPlatform = 'lichess';
let usernameValue = '';

function formView() {
  const rule = selectedPlatform === 'chesscom' ? { min: 2, max: 30 } : { min: 2, max: 25 };
  return `
  <section class="form-grid">
    <div class="form-intro">
      <h1>تحلیل <em>10 بازی اخیر</em> شما با Stockfish</h1>
      <p class="lede">
        نام کاربری عمومی خود را از Chess.com یا Lichess وارد کنید. بدون رمز عبور، بدون ساخت حساب.
        بازی‌ها با موتور واقعی <strong>Stockfish 19</strong> در مرورگر خودتان تحلیل می‌شوند.
      </p>
      <div class="form-facts">
        <span><i class="fas fa-check"></i> 10 بازی اخیر</span>
        <span><i class="fas fa-check"></i> عمق تحلیل 14</span>
        <span><i class="fas fa-check"></i> اجرا روی مرورگر خودت</span>
        <span><i class="fas fa-check"></i> بدون ثبت‌نام</span>
      </div>
    </div>
    <form id="start-form" class="form-panel">
      <div class="platforms" role="radiogroup" aria-label="انتخاب پلتفرم">
        <button type="button" class="platform ${selectedPlatform === 'lichess' ? 'selected' : ''}" data-platform="lichess" aria-pressed="${selectedPlatform === 'lichess'}">
          <span class="p-icon"><i class="fas fa-horse-head"></i></span><span class="p-name">Lichess</span><span class="p-hint">پیشرفت هر بازی (تحلیل مجدد)</span>
        </button>
        <button type="button" class="platform ${selectedPlatform === 'chesscom' ? 'selected' : ''}" data-platform="chesscom" aria-pressed="${selectedPlatform === 'chesscom'}">
          <span class="p-icon"><i class="fas fa-chess-queen"></i></span><span class="p-name">Chess.com</span><span class="p-hint">پیشرفت هر بازی (تحلیل مجدد)</span>
        </button>
      </div>
      <label class="field-label" for="username">نام کاربری</label>
      <input id="username" class="input" type="text" dir="ltr" value="${esc(usernameValue)}"
        placeholder="${selectedPlatform === 'lichess' ? 'lichess username' : 'chess.com username'}"
        autocomplete="off" spellcheck="false" maxlength="${rule.max}" />
      ${state.fetchError ? `<p class="error-banner" role="alert">${esc(state.fetchError)}</p>` : ''}
      <button type="submit" class="btn btn-primary btn-lg cta" id="start-btn"><i class="fas fa-bolt"></i> شروع تحلیل</button>
    </form>
  </section>`;
}

function wireFormEvents() {
  app.querySelectorAll('.platform').forEach((btn) => {
    btn.onclick = () => {
      selectedPlatform = btn.dataset.platform;
      render();
    };
  });
  const input = app.querySelector('#username');
  input?.addEventListener('input', () => (usernameValue = input.value));
  app.querySelector('#start-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const username = usernameValue.trim();
    const pattern = /^[A-Za-z0-9_-]+$/;
    const max = selectedPlatform === 'chesscom' ? 30 : 25;
    if (!pattern.test(username) || username.length < 2 || username.length > max) {
      state.fetchError = `نام کاربری معتبر نیست: 2 تا ${fa(max)} کاراکتر؛ فقط حروف انگلیسی، عدد، خط تیره و زیرخط`;
      render();
      return;
    }
    state.fetchError = null;
    start(selectedPlatform, username);
  });
}

async function start(platform, username) {
  state.phase = 'fetching';
  render();
  try {
    const data = await fetchGames(platform, username);
    state.games = data.games;
    state.statsSummary = data.stats.skippedBrokenPgn > 0 ? `${fa(data.stats.skippedBrokenPgn)} بازی ناقص/خراب رد شد.` : '';
  } catch (e) {
    state.fetchError = (e instanceof ApiClientError && e.message) ? e.message : (ERROR_FA[e.code] ?? 'خطای ناشناخته');
    state.phase = 'form';
    render();
    return;
  }
  await runAnalysis();
}

/* ————— پیشرفت ————— */
function progressView() {
  const pct = state.progress.totalPlys > 0 ? Math.round((state.progress.donePlys / state.progress.totalPlys) * 100) : 0;
  return `
  <section class="prog-grid">
    <div class="prog-main">
      <h1><i class="fas fa-microchip"></i> در حال تحلیل بازی‌ها…</h1>
      <div class="engine-line">
        <span class="status-dot ${state.engineStatus}" aria-hidden="true"></span>
        <i class="fas fa-robot"></i>
        ${state.engineVersion ? `<span dir="ltr">${esc(state.engineVersion)}</span>` : '<span>در حال آماده‌سازی موتور…</span>'}
      </div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="bar-fill" style="width:${pct}%"></div>
      </div>
      <p class="pct">${fa(pct)}٪ — ${fa(state.progress.donePlys)} از ${fa(state.progress.totalPlys)} موقعیت</p>
      ${state.engineError ? `<p class="error-banner" role="alert">${esc(state.engineError)}</p>` : ''}
      <div class="cancel-wrap"><button class="btn btn-danger-outline" id="cancel-btn"><i class="fas fa-xmark"></i> لغو تحلیل</button></div>
    </div>
    <div class="prog-side">
      <p class="games-head"><i class="fas fa-list-ol"></i> بازی‌های در صف تحلیل</p>
      <ol class="games-list">
        ${state.games
          .map((g, i) => {
            const a = state.analyses[i];
            const status = a
              ? `<span class="done">✓</span><span class="acc">دقت ${fa(Math.round(a.accuracy))}٪</span>`
              : i === state.currentGameIdx
                ? `<span class="spinner" aria-hidden="true">⟳</span><span class="acc">در حال تحلیل…</span>`
                : `<span class="pending" aria-hidden="true">○</span><span class="acc">در صف</span>`;
            return `<li>${status}<span class="gdesc">${g.playerColor === 'white' ? '☀' : '☾'} ${esc(g.playerUsername)} vs ${esc(g.opponentUsername)}</span><span class="gmeta">${esc(g.timeClass === 'unknown' ? '' : g.timeClass)}</span></li>`;
          })
          .join('')}
      </ol>
    </div>
  </section>`;
}

async function runAnalysis() {
  state.phase = 'analyzing';
  state.engineError = null;
  state.analyses = [];
  state.report = null;
  state.progress = { donePlys: 0, totalPlys: state.games.reduce((s, g) => s + g.fens.length + 1, 0) };
  state.currentGameIdx = 0;
  render();

  try {
    await client.ensureReady();
  } catch (e) {
    state.engineError = e instanceof Error ? e.message : 'موتور آماده نشد.';
    render();
    return;
  }
  state.engineVersion = client.version;
  state.engineStatus = client.status;

  const runner = new AnalysisRunner(state.games, client, {
    onProgress: (p) => {
      state.progress = { donePlys: p.donePlys, totalPlys: p.totalPlys };
      state.currentGameIdx = p.gameIdx;
      state.engineStatus = client.status;
      if (state.phase === 'analyzing') render();
    },
    onGameDone: (idx, analysis) => {
      const next = state.analyses.slice();
      next[idx] = analysis;
      state.analyses = next;
    },
    onError: (e) => {
      state.engineError = 'موتور در میانه تحلیل خطا داد: ' + e.message;
    },
  });
  currentRunner = runner;

  const outcome = await runner.run();
  state.engineStatus = client.status;
  currentRunner = null;
  if (outcome === null) {
    client.terminate();
    if (!state.engineError) {
      state.phase = 'form';
      render();
      return;
    }
    render();
    return;
  }
  state.report = outcome.report;
  client.terminate();
  state.phase = 'report';
  render();
}

let currentRunner = null;

/* ————— گزارش ————— */
function reportView() {
  const r = state.report;
  if (!r) return '';
  const colorLine = (icon, label, c) =>
    `<div class="color-line"><i class="fas ${icon}"></i><b>${label}</b><span>${fa(c.wins)} برد / ${fa(c.draws)} مساوی / ${fa(c.losses)} باخت${c.accuracy !== null ? ` · دقت ${fa(c.accuracy)}٪` : ''}</span></div>`;
  return `
  <section class="report">
    <header class="report-head">
      <h2 class="section-title"><i class="fas fa-chart-pie"></i> گزارش عملکرد شما</h2>
      <p class="sub">
        ${fa(r.analyzedGames)} بازی تحلیل‌شده از ${PLATFORM_FA[state.games[0]?.platform] ?? ''} —
        نام کاربری: <span dir="ltr">${esc(state.games[0]?.playerUsername ?? '')}</span> · موتور: ${esc(ANALYSIS_CONFIG.engineVersion)}
      </p>
    </header>
    <div class="stat-strip">
      <div class="stat main"><i class="fas fa-gauge-high"></i><span class="num">${fa(r.overallAccuracy)}٪</span><span class="label">دقت کل</span></div>
      <div class="stat win"><i class="fas fa-trophy"></i><span class="num">${fa(r.wins)}</span><span class="label">برد</span></div>
      <div class="stat draw"><i class="fas fa-handshake"></i><span class="num">${fa(r.draws)}</span><span class="label">مساوی</span></div>
      <div class="stat loss"><i class="fas fa-heart-crack"></i><span class="num">${fa(r.losses)}</span><span class="label">باخت</span></div>
      <div class="stat"><i class="fas fa-circle-xmark"></i><span class="num">${fa(r.averages.blundersPerGame)}</span><span class="label">اشتباه بزرگ در هر بازی</span></div>
      <div class="stat"><i class="fas fa-triangle-exclamation"></i><span class="num">${fa(r.averages.mistakesPerGame)}</span><span class="label">اشتباه در هر بازی</span></div>
      <div class="stat"><i class="fas fa-scale-unbalanced"></i><span class="num">${fa(r.averages.inaccuraciesPerGame)}</span><span class="label">نادقتی در هر بازی</span></div>
      <div class="stat"><i class="fas fa-coins"></i><span class="num">${fa(r.averages.avgCentipawnLossPerMove, 0)}</span><span class="label">بای سانتی‌پانی/حرکت</span></div>
    </div>
    <div class="report-grid">
      <div class="rep-main">
        <h3 class="section"><i class="fas fa-layer-group"></i> عملکرد در فازهای بازی</h3>
        <div class="phases">
          ${Object.entries(r.phaseAccuracy)
            .map(([phase, acc]) => {
              const errs = r.phaseErrorCounts[phase];
              return `<div class="phase-row"><span class="phase-name">${PHASE_FA[phase]}</span>${
                acc !== null
                  ? `<div class="phase-bar"><div class="phase-fill" style="width:${Math.round(acc)}%"></div></div><span class="phase-acc">${fa(acc)}٪</span><span class="phase-err">${fa(errs.inaccuracy)} نادقت · ${fa(errs.mistake)} اشتباه · ${fa(errs.blunder)} اشتباه بزرگ</span>`
                  : `<span class="phase-acc muted">بدون حرکت در این فاز</span>`
              }</div>`;
            })
            .join('')}
        </div>
        ${
          r.weaknesses.length > 0
            ? `<h3 class="section"><i class="fas fa-magnifying-glass-chart"></i> نقاط ضعف مشاهده‌شده</h3><ul class="weaknesses">${r.weaknesses.map((w) => `<li><strong>${esc(w.title)}</strong> — ${esc(w.evidence)}</li>`).join('')}</ul>`
            : ''
        }
        ${
          r.priorities.length > 0
            ? `<h3 class="section"><i class="fas fa-list-check"></i> اولویت‌های تمرینی شما</h3><ol class="priorities">${r.priorities.map((p) => `<li><strong>${fa(p.rank)}. ${esc(p.title)}</strong><p>${esc(p.rationale)}</p></li>`).join('')}</ol>`
            : '<p class="muted">در این بازه از بازی‌ها ضعف مشخصی برای پیشنهاد تمرین ثبت نشد — ادامه دهید!</p>'
        }
      </div>
      <aside class="rep-side">
        <h3 class="section"><i class="fas fa-chess-board"></i> بازی‌های تحلیل‌شده</h3>
        <div class="game-rows">
          ${state.games
            .map((g, i) => {
              const a = state.analyses[i];
              const icon = g.result === 'win' ? '★' : g.result === 'loss' ? '✗' : '=';
              const badges = [
                a?.counts.blunder > 0 ? `<span class="badge blunder">${fa(a.counts.blunder)} اشتباه بزرگ</span>` : '',
                a?.counts.mistake > 0 ? `<span class="badge mistake">${fa(a.counts.mistake)} اشتباه</span>` : '',
                a?.counts.missedWin > 0 ? `<span class="badge missed">${fa(a.counts.missedWin)} فرصت از دست رفته</span>` : '',
              ].join('');
              return `<button class="game-row" data-idx="${i}"><span class="res ${g.result}">${icon} ${RESULT_FA[g.result]}</span><span class="vs" dir="ltr">vs ${esc(g.opponentUsername)}</span><span class="gcolor">${g.playerColor === 'white' ? 'سفید' : 'سیاه'}</span><span class="gacc">دقت ${fa(Math.round(a?.accuracy ?? 0))}٪</span><span class="badges">${badges}</span><span class="open-link">مشاهده ←</span></button>`;
            })
            .join('')}
        </div>
        <h3 class="section"><i class="fas fa-adjust"></i> با سفید و سیاه</h3>
        <div class="color-lines">
          ${colorLine('fa-sun', 'با سفید', r.white)}
          ${colorLine('fa-moon', 'با سیاه', r.black)}
        </div>
      </aside>
    </div>
    <div class="actions"><button class="btn btn-primary btn-lg" id="restart-btn"><i class="fas fa-rotate-right"></i> تحلیل بازیکن دیگر</button></div>
    <p class="license-note"><small>تحلیل با موتور ${esc(ANALYSIS_CONFIG.engineVersion)} — مجوز GPLv3 (فایل Copying.txt کنار موتور) — مرورگر شما. هیچ رمز عبوری دریافت یا ذخیره نشده است.</small></p>
  </section>`;
}

/* ————— جزئیات بازی ————— */
function boardHtml(fen, lastMove, flipped) {
  const placement = fen.split(' ')[0] ?? '';
  const ranks = placement.split('/');
  const fileLabels = flipped ? [...'abcdefgh'].reverse() : 'abcdefgh'.split('');
  const rankLabels = Array.from({ length: 8 }, (_, i) => (flipped ? i + 1 : 8 - i));
  let rows = '';
  for (let r = 0; r < 8; r++) {
    const rankStr = ranks[flipped ? r : 7 - r] ?? '';
    let cells = '';
    let file = 0;
    for (const ch of rankStr) {
      if (ch >= '1' && ch <= '8') {
        const n = Number(ch);
        for (let i = 0; i < n; i++, file++) cells += cellHtml('', false, file, 8 - r, (r + file) % 2 === 1, lastMove);
      } else {
        const lower = ch.toLowerCase();
        const white = ch === ch.toUpperCase();
        cells += cellHtml(GLYPH[lower] ?? '', white, file, 8 - r, (r + file) % 2 === 1, lastMove, lower);
        file++;
      }
    }
    rows += `<div class="board-row">${cells}<span class="rank-label">${rankLabels[r]}</span></div>`;
  }
  const fileRow = `<div class="file-row">${fileLabels.map((f) => `<span class="file-label">${f}</span>`).join('')}</div>`;
  return `<div class="board-wrap"><div class="board" dir="ltr" role="img" aria-label="تخته شطرنج">${rows}${fileRow}</div></div>`;
}

function cellHtml(piece, white, file, rank, dark, lastMove, type) {
  const sq = 'abcdefgh'[file] + String(rank);
  const hl = lastMove && (lastMove.from === sq || lastMove.to === sq) ? ' hl' : '';
  return `<div class="cell ${dark ? 'dark' : 'light'}${hl}">${piece && type ? `<img class="piece" src="/assets/pieces/${white ? 'w' : 'b'}${type}.png" alt="" draggable="false" />` : ''}</div>`;
}

function evalChartHtml(graph, marks) {
  const W = 320;
  const H = 90;
  const MID = H / 2;
  if (graph.length < 2) return '';
  const pts = graph.map((cp, i) => {
    const x = (i / (graph.length - 1)) * W;
    const y = MID - (Math.max(-1500, Math.min(1500, cp)) / 1500) * 38;
    return [x, y];
  });
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const dots = marks
    .map((m) => {
      const x = (m.ply / (graph.length - 1)) * W;
      const cp = graph[m.ply] ?? 0;
      const y = MID - (Math.max(-1500, Math.min(1500, cp)) / 1500) * 38;
      const color = m.classification === 'blunder' ? '#c0392b' : '#e67e22';
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${color}" />`;
    })
    .join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="eval-chart" role="img" aria-label="نمودار ارزیابی موقعیت‌ها"><rect x="0" y="0" width="${W}" height="${MID}" fill="rgba(240,246,244,0.9)" /><rect x="0" y="${MID}" width="${W}" height="${MID}" fill="rgba(46,58,52,0.12)" /><line x1="0" y1="${MID}" x2="${W}" y2="${MID}" stroke="#7c9a92" stroke-width="1" /><polygon points="0,${MID} ${line} ${W},${MID}" fill="rgba(255,255,255,0.85)" /><polyline points="${line}" fill="none" stroke="#0f5c46" stroke-width="1.6" />${dots}</svg>`;
}

function detailView() {
  const game = state.games[state.detailIdx];
  const analysis = state.analyses[state.detailIdx];
  if (!game || !analysis) return '';
  const maxPly = game.moves.length;
  const fen = state.ply === 0 ? START_FEN : (game.fens[state.ply - 1] ?? START_FEN);
  const lastMove =
    state.ply === 0
      ? null
      : (() => {
          const uci = game.moves[state.ply - 1] ?? '';
          return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
        })();
  const currentMove = state.ply === 0 ? null : (analysis.moves[state.ply - 1] ?? null);
  const marks = analysis.moves.filter((m) => m.classification === 'blunder' || m.classification === 'mistake');

  return `
  <section class="detail">
    <button class="back-btn" id="back-btn"><i class="fas fa-arrow-right"></i> بازگشت به گزارش</button>
    <header class="detail-head">
      <h2><span class="res ${game.result}">${RESULT_FA[game.result]}</span><span dir="ltr">${esc(game.playerUsername)} vs ${esc(game.opponentUsername)}</span></h2>
      <p class="dmeta">
        ${game.playerColor === 'white' ? 'شما با سفید' : 'شما با سیاه'} · دقت شما: <strong>${fa(Math.round(analysis.accuracy))}٪</strong>
        · ${fa(analysis.counts.blunder)} اشتباه بزرگ · ${fa(analysis.counts.mistake)} اشتباه · ${fa(analysis.counts.inaccuracy)} نادقتی
        ${analysis.counts.missedWin > 0 ? ` · <span class="missed-text">${fa(analysis.counts.missedWin)} فرصت از دست رفته</span>` : ''}
      </p>
    </header>
    <div class="detail-grid">
      <div class="d-board-col">
        ${boardHtml(fen, lastMove, game.playerColor === 'black')}
        <div class="nav" aria-label="ناوبری حرکات">
          <button data-nav="first" aria-label="اولین حرکت"><i class="fas fa-backward-step"></i></button>
          <button data-nav="prev" aria-label="حرکت قبلی"><i class="fas fa-chevron-left"></i></button>
          <span class="ply">حرکت ${fa(state.ply)} از ${fa(maxPly)}</span>
          <button data-nav="next" aria-label="حرکت بعدی"><i class="fas fa-chevron-right"></i></button>
          <button data-nav="last" aria-label="آخرین حرکت"><i class="fas fa-forward-step"></i></button>
        </div>
        ${
          currentMove
            ? `<div class="move-info ${currentMove.classification === 'blunder' || currentMove.classification === 'mistake' ? 'bad' : ''}"><strong>${fa(Math.ceil(currentMove.ply / 2))}. ${esc(currentMove.san)}</strong><span class="cls ${currentMove.classification}">${CLS_FA[currentMove.classification]}</span>${currentMove.isMissedWin ? '<span class="cls missed">فرصت از دست رفته</span>' : ''}${currentMove.bestMoveUci && currentMove.bestMoveUci !== currentMove.uci ? `<span class="better">حرکت بهتر موتور: <strong dir="ltr">${esc(currentMove.bestMoveUci)}</strong></span>` : ''}</div>`
            : ''
        }
        ${evalChartHtml(analysis.evalGraph, marks)}
      </div>
      <aside class="d-side-col">
        <div>
          <h3 class="moves-head"><i class="fas fa-list-ol"></i> حرکات بازی</h3>
          <div class="moves">
            ${game.sans
              .map((san, i) => {
                const cls = analysis.moves[i]?.classification ?? '';
                return `<button class="mv ${cls} ${state.ply === i + 1 ? 'current' : ''}" data-ply="${i + 1}"><span class="mv-no">${fa(Math.floor(i / 2) + 1)}${i % 2 === 0 ? '.' : '…'}</span>${esc(san)}</button>`;
              })
              .join('')}
          </div>
        </div>
        ${
          analysis.keyMoments.length > 0
            ? `<div><h3 class="moves-head"><i class="fas fa-star"></i> لحظات کلیدی</h3><div class="key-moments">${analysis.keyMoments
                .map((km) => `<button class="km" data-ply="${km.ply}"><span class="cls ${km.classification}">${km.isMissedWin ? 'فرصت از دست رفته' : CLS_FA[km.classification]}</span><span dir="ltr">${fa(Math.ceil(km.ply / 2))}. ${esc(km.san)}</span><span class="drop">افت ${fa(km.winPercentDrop)}pp</span></button>`)
                .join('')}</div></div>`
            : ''
        }
      </aside>
    </div>
  </section>`;
}

/* ————— رویدادها ————— */
function wireEvents() {
  if (state.phase === 'form') wireFormEvents();

  if (state.phase === 'analyzing') {
    app.querySelector('#cancel-btn')?.addEventListener('click', () => currentRunner?.cancel());
  }

  if (state.phase === 'report') {
    app.querySelectorAll('.game-row').forEach((btn) => {
      btn.onclick = () => {
        state.detailIdx = Number(btn.dataset.idx);
        state.ply = 0;
        state.phase = 'detail';
        render();
      };
    });
    app.querySelector('#restart-btn')?.addEventListener('click', () => {
      Object.assign(state, { phase: 'form', games: [], analyses: [], report: null, fetchError: null, engineError: null, statsSummary: '' });
      render();
    });
  }

  if (state.phase === 'detail') {
    const maxPly = state.games[state.detailIdx]?.moves.length ?? 0;
    const go = (p) => {
      state.ply = Math.max(0, Math.min(maxPly, p));
      render();
    };
    app.querySelector('#back-btn')?.addEventListener('click', () => {
      state.phase = 'report';
      render();
    });
    app.querySelectorAll('[data-nav]').forEach((b) =>
      b.addEventListener('click', () => {
        const dir = b.dataset.nav;
        go(dir === 'first' ? 0 : dir === 'prev' ? state.ply - 1 : dir === 'next' ? state.ply + 1 : maxPly);
      })
    );
    app.querySelectorAll('[data-ply]').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.ply))));
  }
}

document.addEventListener('keydown', (e) => {
  if (state.phase !== 'detail') return;
  const maxPly = state.games[state.detailIdx]?.moves.length ?? 0;
  if (e.key === 'ArrowLeft') state.ply = Math.max(0, state.ply - 1);
  else if (e.key === 'ArrowRight') state.ply = Math.min(maxPly, state.ply + 1);
  else if (e.key === 'Home') state.ply = 0;
  else if (e.key === 'End') state.ply = maxPly;
  else return;
  render();
});

/* ————— شروع از لینک ایندکس: /app?platform=lichess&username=x&autostart=1 ————— */
const qp = new URLSearchParams(location.search);
const qUser = (qp.get('username') || '').trim();
const qPlatform = qp.get('platform') === 'chesscom' ? 'chesscom' : qp.get('platform') === 'lichess' ? 'lichess' : null;
if (qPlatform) selectedPlatform = qPlatform;
if (qUser) usernameValue = qUser;
if (qUser && /^[A-Za-z0-9_-]{2,30}$/.test(qUser) && qp.get('autostart') === '1') {
  start(selectedPlatform, qUser);
} else {
  render();
}