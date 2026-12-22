/**
 * پردازش PGN — بدون وابستگی خارجی.
 * پارس هدرها + توکینایز movetext (حذف کامنت، واریاسیون‌های تو در تو، NAG، شماره حرکت‌ها)
 * و بازپخش SANها روی هسته قوانین (chess-rules.js).
 */
import {
  createStartPosition,
  sanToMove,
  applyMove,
  moveToUci,
  toFen,
  isCheckmate,
  isStalemate,
} from './chess-rules.js';

/** خواندن هدرهای PGN — آرایه‌ای از [کلید، مقدار] به ترتیب ظهور */
export function parseHeaders(pgn) {
  const headers = {};
  const re = /^\s*\[\s*(\w+)\s+"([^"]*)"\s*\]\s*$/gm;
  let m;
  while ((m = re.exec(pgn)) !== null) {
    headers[m[1]] = m[2];
  }
  return headers;
}

/** جداسازی movetext از متن PGN (بعد از آخرین هدر) */
function extractMovetext(pgn) {
  const re = /(?:^|\n)\s*\[\s*\w+\s+"[^"]*"\s*\]\s*(?=\n|$)/g;
  let lastEnd = 0;
  let m;
  while ((m = re.exec(pgn)) !== null) lastEnd = m.index + m[0].length;
  return pgn.slice(lastEnd);
}

const RESULT_TOKENS = ['1-0', '0-1', '1/2-1/2', '*'];

/** آیا توکن شبیه SAN قابل قبول است؟ — همان منطق ساختاری sanToMove (بدون نیاز به موقعیت) */
function plausibleSan(token) {
  let t = token.replace(/[+#!?]+$/, '').replace(/e\.p\.?$/i, '');
  if (/^[Oo0](-[Oo0]){1,2}$/.test(t)) return true;
  const promo = t.match(/=([QRBN])$/);
  if (promo) t = t.slice(0, promo.index);
  if (!/^[a-h][1-8]$/.test(t.slice(-2))) return false;
  const from = t.slice(0, -2).replace(/x$/, '');
  return /^$|^[KQRBN]$|^[KQRBN][a-h]$|^[KQRBN][1-8]$|^[KQRBN][a-h][1-8]$|^[a-h]$|^[a-h][1-8]$/.test(from);
}

/** توکینایز movetext → فهرست SAN به ترتیب + نتیجه (در صورت وجود) */
export function parseMovetext(movetext) {
  // کامنت‌ها
  let text = movetext.replace(/\{[^}]*\}/gs, ' ');
  // کامنت تا انتهای خط
  text = text.replace(/;[^\n]*/g, ' ');
  // واریاسیون‌های تو در تو (داخل پرانتز) — حذف با پیمایش متوازن
  let out = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  text = out;
  // NAG ها
  text = text.replace(/\$\d+/g, ' ');

  const sans = [];
  let result = null;
  for (const raw of text.split(/\s+/)) {
    const token = raw.trim();
    if (!token) continue;
    if (RESULT_TOKENS.includes(token)) {
      result = token;
      break;
    }
    // شماره حرکت: "12." یا "12..." یا "12. e4"
    const stripped = token.replace(/^\d+\.*(.*)$/, '$1');
    if (!stripped) continue;
    if (plausibleSan(stripped)) {
      sans.push(stripped);
    } else if (/^[KQRBNa-hOo0]/.test(stripped)) {
      // توکن شبیه حرکت است ولی قابل پارس نیست (مثل e9) → PGN خراب، نه حذف بی‌صدا
      throw new Error(`توکن حرکتی نامعتبر در movetext: «${stripped}»`);
    }
    // توکن‌های غیرحرکتی (نمادهای ارزیابی و…) نادیده گرفته می‌شوند
  }
  return { sans, result };
}

/**
 * بازپخش SANها از موقعیت شروع استاندارد.
 * خروجی: { sans, uci, fens, finalPos } — fens[k] بعد از حرکت k.
 * حرکت نامعتبر → خطا با شماره حرکت (PGN خراب).
 */
export function replayGame(sans) {
  let pos = createStartPosition();
  const uci = [];
  const fens = [];
  for (let i = 0; i < sans.length; i++) {
    const move = sanToMove(pos, sans[i]);
    if (!move) {
      throw new Error(`حرکت نامعتبر در PGN: #${i + 1} «${sans[i]}»`);
    }
    pos = applyMove(pos, move);
    uci.push(moveToUci(move));
    fens.push(toFen(pos));
  }
  return { sans, uci, fens, finalPos: pos };
}

/** بازی کامل: متن PGN → هدرها + بازپخش. خطا را به بالا می‌فرستد. */
export function parseAndReplay(pgn) {
  const headers = parseHeaders(pgn);
  const movetext = extractMovetext(pgn);
  const { sans, result } = parseMovetext(movetext);
  const replay = replayGame(sans);
  return { headers, result: result ?? headers.Result ?? null, ...replay, isMate: isCheckmate(replay.finalPos), isStalemate: isStalemate(replay.finalPos) };
}
