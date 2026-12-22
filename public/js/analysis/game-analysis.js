/**
 * تحلیل مستقل یک بازی از ارزیابی‌های واقعی موتور.
 * evals: به ازای هر ply از ۰ (موقعیت شروع) تا N — cpWhite از دید سفید.
 * evalBefore حرکت ply p از موقعیت p−1 (ارزش بهترین خط موتور) و evalAfter از p می‌آید.
 */
import { accuracyFromWinDrop, evalToWinPercent, meanAccuracy, EVAL_CHART_CLAMP } from './accuracy.js';
import { classifyMove } from './classification.js';
import { detectPhase } from './phases.js';

export function analyzeGame({ meta, moves, evals }) {
  if (evals.length !== moves.length + 1) {
    throw new Error('evals باید به تعداد حرکت‌ها+۱ باشد (ply=0..N)');
  }

  const toPlayerPov = (cpWhite, color) => (color === 'w' ? cpWhite : -cpWhite);
  const moveEvals = [];
  const phaseAccs = { opening: [], middlegame: [], endgame: [] };
  const phaseErrors = {
    opening: { inaccuracy: 0, mistake: 0, blunder: 0 },
    middlegame: { inaccuracy: 0, mistake: 0, blunder: 0 },
    endgame: { inaccuracy: 0, mistake: 0, blunder: 0 },
  };

  for (const move of moves) {
    const before = evals[move.ply - 1];
    const after = evals[move.ply];
    const evalBeforeCp = toPlayerPov(before.cpWhite, move.color);
    const evalAfterCp = toPlayerPov(after.cpWhite, move.color);
    const winBefore = evalToWinPercent(evalBeforeCp);
    const winAfter = evalToWinPercent(evalAfterCp);
    const drop = Math.max(0, winBefore - winAfter);

    const { classification, isMissedWin } = classifyMove({
      winPercentBefore: winBefore,
      winPercentAfter: winAfter,
      playedUci: move.uci,
      bestMoveUci: before.bestMoveUci,
    });

    const phase = detectPhase(move.fenAfter, move.ply);
    const acc = accuracyFromWinDrop(drop);
    phaseAccs[phase].push(acc);
    if (classification === 'inaccuracy') phaseErrors[phase].inaccuracy++;
    if (classification === 'mistake') phaseErrors[phase].mistake++;
    if (classification === 'blunder') phaseErrors[phase].blunder++;

    moveEvals.push({
      ply: move.ply,
      san: move.san,
      uci: move.uci,
      color: move.color,
      phase,
      evalBeforeCp,
      evalAfterCp,
      winPercentBefore: winBefore,
      winPercentAfter: winAfter,
      winPercentDrop: drop,
      centipawnLoss: Math.max(0, evalBeforeCp - evalAfterCp),
      classification,
      isMissedWin,
      accuracyPerMove: acc,
      bestMoveUci: before.bestMoveUci,
    });
  }

  const countBy = (cls) => moveEvals.filter((m) => m.classification === cls).length;

  const counts = {
    total: moveEvals.length,
    best: countBy('best'),
    good: countBy('good'),
    inaccuracy: phaseErrors.opening.inaccuracy + phaseErrors.middlegame.inaccuracy + phaseErrors.endgame.inaccuracy,
    mistake: phaseErrors.opening.mistake + phaseErrors.middlegame.mistake + phaseErrors.endgame.mistake,
    blunder: phaseErrors.opening.blunder + phaseErrors.middlegame.blunder + phaseErrors.endgame.blunder,
    missedWin: moveEvals.filter((m) => m.isMissedWin).length,
  };

  const phaseAccuracy = {
    opening: phaseAccs.opening.length ? meanAccuracy(phaseAccs.opening) : null,
    middlegame: phaseAccs.middlegame.length ? meanAccuracy(phaseAccs.middlegame) : null,
    endgame: phaseAccs.endgame.length ? meanAccuracy(phaseAccs.endgame) : null,
  };

  const keyMoments = moveEvals
    .filter((m) => m.isMissedWin || m.classification === 'blunder' || m.classification === 'mistake')
    .sort((a, b) => b.winPercentDrop - a.winPercentDrop)
    .slice(0, 8);

  return {
    gameId: meta.id,
    meta,
    accuracy: meanAccuracy(moveEvals.map((m) => m.accuracyPerMove)),
    moves: moveEvals,
    counts,
    phaseAccuracy,
    phaseErrorCounts: phaseErrors,
    evalGraph: evals.map((e) => Math.max(-EVAL_CHART_CLAMP, Math.min(EVAL_CHART_CLAMP, e.cpWhite))),
    keyMoments,
  };
}
