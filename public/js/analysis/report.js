/**
 * گزارش تجمیعی ۱۰ بازی — فقط از شواهد واقعی بازی‌های تحلیل‌شده (بدون توصیه کلی).
 * قواعد مستند: docs/V1_DELIVERY_REPORT.md و README.
 */
import { meanAccuracy } from './accuracy.js';

export const REPORT_RULES = {
  phaseGap: 3,
  openingMinErrors: 3,
  blunderMin: 3,
  missedWinMin: 2,
  colorGapMin: 2,
  colorAccuracyGap: 5,
};

function sumPhaseErrors(games, phase) {
  const total = { inaccuracy: 0, mistake: 0, blunder: 0 };
  for (const g of games) {
    total.inaccuracy += g.phaseErrorCounts[phase].inaccuracy;
    total.mistake += g.phaseErrorCounts[phase].mistake;
    total.blunder += g.phaseErrorCounts[phase].blunder;
  }
  return total;
}

function phaseMean(games, phase) {
  const vals = games.map((g) => g.phaseAccuracy[phase]).filter((v) => v !== null);
  return vals.length ? meanAccuracy(vals) : null;
}

function colorStats(games, color) {
  const mine = games.filter((g) => g.meta.playerColor === color);
  const accs = mine.map((g) => g.accuracy);
  return {
    games: mine.length,
    wins: mine.filter((g) => g.meta.result === 'win').length,
    draws: mine.filter((g) => g.meta.result === 'draw').length,
    losses: mine.filter((g) => g.meta.result === 'loss').length,
    accuracy: accs.length ? meanAccuracy(accs) : null,
  };
}

function fa(n) {
  return Number(n).toLocaleString('fa-IR', { maximumFractionDigits: 1 });
}

export function buildPlayerReport(games) {
  if (games.length === 0) throw new Error('برای ساخت گزارش حداقل یک بازی تحلیل‌شده لازم است');

  const totalMoves = games.reduce((s, g) => s + g.counts.total, 0);
  const totalBlunders = games.reduce((s, g) => s + g.counts.blunder, 0);
  const totalMistakes = games.reduce((s, g) => s + g.counts.mistake, 0);
  const totalInaccuracies = games.reduce((s, g) => s + g.counts.inaccuracy, 0);
  const totalMissedWins = games.reduce((s, g) => s + g.counts.missedWin, 0);
  const totalCpl = games.reduce((s, g) => s + g.moves.reduce((s2, m) => s2 + m.centipawnLoss, 0), 0);
  const overallAccuracy = meanAccuracy(games.map((g) => g.accuracy));

  const white = colorStats(games, 'white');
  const black = colorStats(games, 'black');

  const phaseAccuracy = {
    opening: phaseMean(games, 'opening'),
    middlegame: phaseMean(games, 'middlegame'),
    endgame: phaseMean(games, 'endgame'),
  };
  const phaseErrorCounts = {
    opening: sumPhaseErrors(games, 'opening'),
    middlegame: sumPhaseErrors(games, 'middlegame'),
    endgame: sumPhaseErrors(games, 'endgame'),
  };

  const openingErrTotal =
    phaseErrorCounts.opening.inaccuracy + phaseErrorCounts.opening.mistake + phaseErrorCounts.opening.blunder;
  const endgameErrTotal =
    phaseErrorCounts.endgame.inaccuracy + phaseErrorCounts.endgame.mistake + phaseErrorCounts.endgame.blunder;

  const weaknesses = [];
  if (
    openingErrTotal >= REPORT_RULES.openingMinErrors ||
    (phaseAccuracy.opening !== null && phaseAccuracy.opening < overallAccuracy - REPORT_RULES.phaseGap)
  ) {
    weaknesses.push({
      key: 'opening_errors',
      title: 'خطاهای تکرارشونده در گشایش',
      evidence: `${fa(openingErrTotal)} خطا در گشایش بازی‌های تحلیل‌شده؛ دقت گشایش ${fa(phaseAccuracy.opening ?? 0)} در برابر دقت کل ${fa(overallAccuracy)}`,
    });
  }

  const midDecisions = games.reduce(
    (s, g) =>
      s +
      g.moves.filter(
        (m) =>
          m.phase === 'middlegame' &&
          (m.classification === 'blunder' || m.classification === 'mistake') &&
          m.winPercentBefore >= 60
      ).length,
    0
  );
  if (midDecisions >= REPORT_RULES.openingMinErrors) {
    weaknesses.push({
      key: 'middlegame_decisions',
      title: 'تصمیم‌گیری در وسط بازی',
      evidence: `${fa(midDecisions)} اشتباه/اشتباه بزرگ در وسط بازی از موقعیت‌های بهتر (Win%≥60) — بازی‌های در دست رس را نیمه‌کاره گذاشته‌اید`,
    });
  }

  if (
    endgameErrTotal >= REPORT_RULES.openingMinErrors ||
    (phaseAccuracy.endgame !== null && phaseAccuracy.endgame < overallAccuracy - REPORT_RULES.phaseGap)
  ) {
    weaknesses.push({
      key: 'endgame_technique',
      title: 'فن آخر بازی',
      evidence: `${fa(endgameErrTotal)} خطا در آخر بازی؛ دقت آخر بازی ${fa(phaseAccuracy.endgame ?? 0)} در برابر دقت کل ${fa(overallAccuracy)}`,
    });
  }

  if (totalBlunders >= REPORT_RULES.blunderMin) {
    const tactical = games.reduce(
      (s, g) => s + g.moves.filter((m) => m.classification === 'blunder' && m.winPercentDrop >= 20).length,
      0
    );
    weaknesses.push({
      key: 'tactical_blunders',
      title: 'ضعف تاکتیکی',
      evidence: `${fa(totalBlunders)} اشتباه بزرگ در ${fa(games.length)} بازی؛ ${fa(tactical)} مورد آن افت شدید (≥۲۰pp) — نشانه از دست دادن تاکتیک‌های کوتاه`,
    });
  }

  if (totalMissedWins >= REPORT_RULES.missedWinMin) {
    weaknesses.push({
      key: 'missed_wins',
      title: 'فرصت‌های برنده از دست رفته',
      evidence: `${fa(totalMissedWins)} بار موقعیت تقریباً برنده (Win%≥90) به موقعیت نامطمئن (Win%≤60) تبدیل شده است`,
    });
  }

  if (white.accuracy !== null && black.accuracy !== null) {
    const better = white.accuracy >= black.accuracy ? white : black;
    const worse = better === white ? black : white;
    if (
      Math.abs(white.games - black.games) <= REPORT_RULES.colorGapMin &&
      worse.games >= 2 &&
      Math.abs(white.accuracy - black.accuracy) >= REPORT_RULES.colorAccuracyGap
    ) {
      const betterName = better === white ? 'سفید' : 'سیاه';
      const worseName = worse === white ? 'سفید' : 'سیاه';
      weaknesses.push({
        key: 'color_side',
        title: `عملکرد ضعیف‌تر با ${worseName}`,
        evidence: `دقت با ${betterName}: ${fa(better.accuracy ?? 0)} در ${fa(better.games)} بازی — دقت با ${worseName}: ${fa(worse.accuracy ?? 0)} در ${fa(worse.games)} بازی`,
      });
    }
  }

  // اولویت‌های تمرینی — حداکثر ۳، امتیاز از شمارش شواهد
  const scored = [];
  if (totalBlunders >= REPORT_RULES.blunderMin) {
    scored.push({
      key: 'tactics',
      score: totalBlunders * 10 + (totalMissedWins >= REPORT_RULES.missedWinMin ? 15 : 0),
      title: 'حل تمرین تاکتیک روزانه (موتوهای کوتاه)',
      rationale: `${fa(totalBlunders)} اشتباه بزرگ در ${fa(games.length)} بازی ثبت شده است؛ بیشترین امتیاز از دست رفتنی شما تاکتیک است`,
    });
  }
  if (
    openingErrTotal >= REPORT_RULES.openingMinErrors ||
    (phaseAccuracy.opening !== null && phaseAccuracy.opening < overallAccuracy - REPORT_RULES.phaseGap)
  ) {
    scored.push({
      key: 'opening',
      score: openingErrTotal * 8,
      title: 'مرور گشایش‌های بازی‌های این دوره',
      rationale: `بیشترین خطای ساختاری شما در گشایش است (${fa(openingErrTotal)} خطا)؛ گشایش‌های همین ${fa(games.length)} بازی را در خط اصلی مرور کنید`,
    });
  }
  if (midDecisions >= REPORT_RULES.openingMinErrors) {
    scored.push({
      key: 'middlegame',
      score: midDecisions * 7,
      title: 'تمرین ارزیابی و طرح برنامه در وسط بازی',
      rationale: `${fa(midDecisions)} بار در وسط بازی از موقعیت برتر امتیاز داده‌اید؛ پیش از هر حرکت، حرکت‌های حریف را بررسی کنید`,
    });
  }
  if (
    phaseAccuracy.endgame !== null &&
    (endgameErrTotal >= REPORT_RULES.openingMinErrors ||
      phaseAccuracy.endgame < overallAccuracy - REPORT_RULES.phaseGap)
  ) {
    scored.push({
      key: 'endgame',
      score: endgameErrTotal * 8 + 5,
      title: 'آخر بازی‌های پایه (فیل/اسب، رخ)',
      rationale: `دقت آخر بازی شما ${fa(phaseAccuracy.endgame ?? 0)} و کمتر از میانگین کل است؛ با آخر بازی‌های بنیادی تمرین کنید`,
    });
  }
  if (totalMissedWins >= REPORT_RULES.missedWinMin) {
    scored.push({
      key: 'conversion',
      score: totalMissedWins * 6,
      title: 'تثبیت و تبدیل موقعیت برنده',
      rationale: `${fa(totalMissedWins)} موقعیت تقریباً برنده از دست رفته است؛ تمرین تبدیل برتری اولویت مستقل شماست`,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const priorities = scored.slice(0, 3).map((p, i) => ({
    rank: i + 1,
    key: p.key,
    title: p.title,
    rationale: p.rationale,
  }));

  return {
    analyzedGames: games.length,
    wins: games.filter((g) => g.meta.result === 'win').length,
    draws: games.filter((g) => g.meta.result === 'draw').length,
    losses: games.filter((g) => g.meta.result === 'loss').length,
    white,
    black,
    overallAccuracy,
    averages: {
      blundersPerGame: totalBlunders / games.length,
      mistakesPerGame: totalMistakes / games.length,
      inaccuraciesPerGame: totalInaccuracies / games.length,
      avgCentipawnLossPerMove: totalMoves > 0 ? totalCpl / totalMoves : 0,
    },
    phaseAccuracy,
    phaseErrorCounts,
    weaknesses,
    priorities,
  };
}
