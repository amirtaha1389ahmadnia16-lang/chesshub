/**
 * طبقه‌بندی حرکت‌ها — آستانه‌های مستند و یکپارچه (docs/V1_DELIVERY_REPORT.md).
 * مبنا: افت درصد برد بازیکنِ نوبت‌دار بین موقعیت قبل و بعد از حرکت خودش.
 */

export const CLASSIFICATION_THRESHOLDS = {
  blunder: 15, // ≥ این افت → اشتباه بزرگ (≈ ≥۲ پیاده در موقعیت متوازن)
  mistake: 7, // ≈ ≥۱ پیاده
  inaccuracy: 3, // ≈ ≥۰.۴ پیاده
  bestEpsilon: 0.5,
};

export const MISSED_WIN_RULES = { winPercentBefore: 90, winPercentAfter: 60 };

export function classifyMove({ winPercentBefore, winPercentAfter, playedUci, bestMoveUci }) {
  const drop = Math.max(0, winPercentBefore - winPercentAfter);
  const t = CLASSIFICATION_THRESHOLDS;

  const isMissedWin =
    winPercentBefore >= MISSED_WIN_RULES.winPercentBefore &&
    winPercentAfter <= MISSED_WIN_RULES.winPercentAfter;

  let classification;
  if (bestMoveUci !== null && bestMoveUci !== undefined && playedUci === bestMoveUci) {
    classification = 'best';
  } else if (drop <= t.bestEpsilon) {
    classification = 'best';
  } else if (drop >= t.blunder) {
    classification = 'blunder';
  } else if (drop >= t.mistake) {
    classification = 'mistake';
  } else if (drop >= t.inaccuracy) {
    classification = 'inaccuracy';
  } else {
    classification = 'good';
  }
  return { classification, isMissedWin };
}
