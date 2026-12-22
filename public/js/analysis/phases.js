/**
 * تشخیص فاز — روشی محافظه‌کارانه و مستند:
 * گشایش ply ≤ 16؛ آخر بازی: مهره غیرپیاده دو طرف ≤ 13 امتیاز؛ در غیر این صورت وسط بازی.
 */

export const PHASE_RULES = { openingPly: 16, endgameNonPawnMaterial: 13 };

const PIECE_VALUES = { n: 3, b: 3, r: 5, q: 9, p: 0, k: 0 };

export function detectPhase(fen, ply) {
  if (ply <= PHASE_RULES.openingPly) return 'opening';
  const placement = fen.split(' ')[0] ?? '';
  let nonPawn = 0;
  for (const ch of placement) {
    const lower = ch.toLowerCase();
    if (PIECE_VALUES[lower] !== undefined && lower !== 'p' && lower !== 'k') {
      nonPawn += PIECE_VALUES[lower];
    }
  }
  return nonPawn <= PHASE_RULES.endgameNonPawnMaterial ? 'endgame' : 'middlegame';
}
