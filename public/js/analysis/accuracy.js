/**
 * تبدیل ارزیابی به درصد برد و دقت — فرمول‌های Lichess (مرجع عمومی github.com/lichess-org/lila).
 * اجرا در مرورگر و Node (تست) — بدون وابستگی.
 */

/** ارزیابی کالیبره‌شده برای مات */
export const MATE_CP = 10000;

/** سقف ارزیابی برای رسم نمودار */
export const EVAL_CHART_CLAMP = 1500;

/** سانتی‌پان → درصد برد سفید */
export function cpToWinPercent(cp) {
  const x = 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
  return Math.min(100, Math.max(0, 50 + 50 * x));
}

/** ارزیابی موتور → درصد برد سفید (مرز مات دقیقاً 100/0) */
export function evalToWinPercent(cpWhite) {
  const c = Math.max(-MATE_CP, Math.min(MATE_CP, cpWhite));
  if (c >= MATE_CP) return 100;
  if (c <= -MATE_CP) return 0;
  return cpToWinPercent(c);
}

/** دقت یک حرکت از افت درصد برد (pp) */
export function accuracyFromWinDrop(dropPercent) {
  const acc = 103.1668 * Math.exp(-0.04354 * Math.max(0, dropPercent)) - 3.1668;
  return Math.min(100, Math.max(0, acc));
}

export function meanAccuracy(values) {
  if (values.length === 0) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** امتیاز موتور (دید نوبت‌دار) → cp سفید؛ مات کالیبره ±MATE_CP */
export function scoreToCpWhite(scoreCp, mateIn, turn) {
  if (mateIn !== null && mateIn !== undefined) {
    const whiteSign = turn === 'w' ? 1 : -1;
    return mateIn > 0 ? MATE_CP * whiteSign : -MATE_CP * whiteSign;
  }
  if (scoreCp !== null && scoreCp !== undefined) {
    return turn === 'w' ? scoreCp : -scoreCp;
  }
  return 0;
}
