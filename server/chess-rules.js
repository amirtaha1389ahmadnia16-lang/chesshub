/**
 * هسته قوانین شطرنج — بدون وابستگی خارجی (الزام معماری جدید).
 * صفحه: آرایه ۶۴خانه‌ای؛ اندیس 0 = a8 (ترتیب FEN)، اندیس 56 = a1.
 * position = { board: (null|{type,color})[64], turn:'w'|'b', castling:string, ep:int|null, halfmove:int, fullmove:int }
 */

export const PIECES = 'pnbrqk';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function squareToIndex(name) {
  // 'e2' → اندیس
  const file = name.charCodeAt(0) - 97; // a=0
  const rank = Number(name[1]);
  if (file < 0 || file > 7 || rank < 1 || rank > 8) return -1;
  return (8 - rank) * 8 + file;
}

export function indexToSquare(idx) {
  const rank = 8 - Math.floor(idx / 8);
  const file = idx % 8;
  return String.fromCharCode(97 + file) + String(rank);
}

function fileOf(idx) {
  return idx % 8;
}
function rankOf(idx) {
  // رتبه واقعی 1..8
  return 8 - Math.floor(idx / 8);
}

export function createStartPosition() {
  return parseFen(START_FEN);
}

export function parseFen(fen) {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) throw new Error('FEN نامعتبر');
  const [placement, turn, castling, ep, halfmove, fullmove] = parts;
  const board = new Array(64).fill(null);
  let idx = 0;
  for (const ch of placement) {
    if (ch === '/') continue;
    if (ch >= '1' && ch <= '8') {
      idx += Number(ch);
    } else {
      const lower = ch.toLowerCase();
      if (!PIECES.includes(lower)) throw new Error('FEN نامعتبر: مهره ' + ch);
      board[idx] = { type: lower, color: ch === ch.toUpperCase() ? 'w' : 'b' };
      idx++;
    }
  }
  if (idx !== 64) throw new Error('FEN نامعتبر: تعداد خانه‌ها');
  return {
    board,
    turn: turn === 'b' ? 'b' : 'w',
    castling: castling === '-' ? '' : castling,
    ep: ep && ep !== '-' ? squareToIndex(ep) : null,
    halfmove: Number(halfmove ?? 0) || 0,
    fullmove: Number(fullmove ?? 1) || 1,
  };
}

export function toFen(pos) {
  let placement = '';
  for (let row = 0; row < 8; row++) {
    let empty = 0;
    for (let col = 0; col < 8; col++) {
      const p = pos.board[row * 8 + col];
      if (!p) {
        empty++;
      } else {
        if (empty) {
          placement += empty;
          empty = 0;
        }
        placement += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
    }
    if (empty) placement += empty;
    if (row < 7) placement += '/';
  }
  return [
    placement,
    pos.turn,
    pos.castling || '-',
    pos.ep === null || pos.ep === undefined ? '-' : indexToSquare(pos.ep),
    pos.halfmove,
    pos.fullmove,
  ].join(' ');
}

function idxOnBoard(f, r) {
  return f >= 0 && f < 8 && r >= 1 && r <= 8;
}

/** آیا خانه sq از سمت byColor تهدید می‌شود؟ */
export function isSquareAttacked(pos, sq, byColor) {
  const f = fileOf(sq);
  const r = rankOf(sq);
  const b = pos.board;

  // پیاده
  const pawnDir = byColor === 'w' ? 1 : -1; // پیاده سفید به سمت رتبه بالاتر حمله می‌کند (از رتبه sq-1)
  for (const df of [-1, 1]) {
    const sf = f + df;
    const sr = r - pawnDir;
    if (idxOnBoard(sf, sr)) {
      const p = b[(8 - sr) * 8 + sf];
      if (p && p.color === byColor && p.type === 'p') return true;
    }
  }
  // اسب
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
    const sf = f + df;
    const sr = r + dr;
    if (idxOnBoard(sf, sr)) {
      const p = b[(8 - sr) * 8 + sf];
      if (p && p.color === byColor && p.type === 'n') return true;
    }
  }
  // شاه
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const sf = f + df;
      const sr = r + dr;
      if (idxOnBoard(sf, sr)) {
        const p = b[(8 - sr) * 8 + sf];
        if (p && p.color === byColor && p.type === 'k') return true;
      }
    }
  }
  // خطی: رخ/وزیر و اریب: فیل/وزیر
  const lines = [
    { dirs: [[1, 0], [-1, 0], [0, 1], [0, -1]], types: ['r', 'q'] },
    { dirs: [[1, 1], [1, -1], [-1, 1], [-1, -1]], types: ['b', 'q'] },
  ];
  for (const { dirs, types } of lines) {
    for (const [df, dr] of dirs) {
      let sf = f + df;
      let sr = r + dr;
      while (idxOnBoard(sf, sr)) {
        const p = b[(8 - sr) * 8 + sf];
        if (p) {
          if (p.color === byColor && types.includes(p.type)) return true;
          break;
        }
        sf += df;
        sr += dr;
      }
    }
  }
  return false;
}

export function findKing(pos, color) {
  for (let i = 0; i < 64; i++) {
    const p = pos.board[i];
    if (p && p.type === 'k' && p.color === color) return i;
  }
  return -1;
}

export function isInCheck(pos, color = pos.turn) {
  const k = findKing(pos, color);
  if (k < 0) return false;
  return isSquareAttacked(pos, k, color === 'w' ? 'b' : 'w');
}

function pushIfLegal(pos, from, to, promotion, out) {
  const mover = pos.board[from];
  const nb = pos.board.slice();
  nb[to] = promotion ? { type: promotion, color: mover.color } : mover;
  nb[from] = null;
  const np = { ...pos, board: nb, turn: mover.color === 'w' ? 'b' : 'w' };
  if (!isSquareAttacked(np, findKing(np, mover.color), mover.color === 'w' ? 'b' : 'w')) {
    out.push({ from, to, promotion: promotion ?? null });
  }
}

function slidingMoves(pos, from, dirs, out, promotionsOnly = false) {
  const mover = pos.board[from];
  const f0 = fileOf(from);
  const r0 = rankOf(from);
  for (const [df, dr] of dirs) {
    let f = f0 + df;
    let r = r0 + dr;
    while (idxOnBoard(f, r)) {
      const to = (8 - r) * 8 + f;
      const target = pos.board[to];
      if (!target) {
        pushIfLegal(pos, from, to, null, out);
      } else {
        if (target.color !== mover.color) pushIfLegal(pos, from, to, null, out);
        break;
      }
      f += df;
      r += dr;
    }
  }
}

function knightTargets(f, r) {
  const res = [];
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
    const sf = f + df;
    const sr = r + dr;
    if (idxOnBoard(sf, sr)) res.push((8 - sr) * 8 + sf);
  }
  return res;
}

/** همه حرکت‌های قانونی از یک خانه (شامل ارتقاها؛ شامل قلبه اگر از خانه شاه باشد) */
export function legalMovesFrom(pos, from) {
  const piece = pos.board[from];
  if (!piece) return [];
  const out = [];
  const f = fileOf(from);
  const r = rankOf(from);

  if (piece.type === 'p') {
    const dir = piece.color === 'w' ? 1 : -1; // در فضای رتبه: سفید به رتبه بالاتر
    const startRank = piece.color === 'w' ? 2 : 7;
    const promoRank = piece.color === 'w' ? 8 : 1;
    // پیشروی
    if (idxOnBoard(f, r + dir)) {
      const to = (8 - (r + dir)) * 8 + f;
      if (!pos.board[to]) {
        if (r + dir === promoRank) {
          for (const pr of ['q', 'r', 'b', 'n']) pushIfLegal(pos, from, to, pr, out);
        } else {
          pushIfLegal(pos, from, to, null, out);
          // دوخانه از خانه شروع
          if (r === startRank) {
            const to2 = (8 - (r + 2 * dir)) * 8 + f;
            if (!pos.board[to2]) pushIfLegal(pos, from, to2, null, out);
          }
        }
      }
    }
    // گرفتن
    for (const df of [-1, 1]) {
      const sf = f + df;
      const sr = r + dir;
      if (!idxOnBoard(sf, sr)) continue;
      const to = (8 - sr) * 8 + sf;
      const target = pos.board[to];
      if (target && target.color !== piece.color) {
        if (sr === promoRank) {
          for (const pr of ['q', 'r', 'b', 'n']) pushIfLegal(pos, from, to, pr, out);
        } else {
          pushIfLegal(pos, from, to, null, out);
        }
      } else if (!target && pos.ep === to) {
        pushIfLegal(pos, from, to, null, out); // آن‌پاسان
      }
    }
    return out;
  }

  if (piece.type === 'n') {
    for (const to of knightTargets(f, r)) {
      const t = pos.board[to];
      if (!t || t.color !== piece.color) pushIfLegal(pos, from, to, null, out);
    }
    return out;
  }

  if (piece.type === 'b') slidingMoves(pos, from, [[1, 1], [1, -1], [-1, 1], [-1, -1]], out);
  if (piece.type === 'r') slidingMoves(pos, from, [[1, 0], [-1, 0], [0, 1], [0, -1]], out);
  if (piece.type === 'q') {
    slidingMoves(pos, from, [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], out);
  }
  if (piece.type === 'k') {
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!df && !dr) continue;
        const sf = f + df;
        const sr = r + dr;
        if (!idxOnBoard(sf, sr)) continue;
        const to = (8 - sr) * 8 + sf;
        const t = pos.board[to];
        if (!t || t.color !== piece.color) pushIfLegal(pos, from, to, null, out);
      }
    }
    // قلبه
    const homeRank = piece.color === 'w' ? 1 : 8;
    if (r === homeRank && f === 4 && !isSquareAttacked(pos, from, piece.color === 'w' ? 'b' : 'w')) {
      const rights = piece.color === 'w' ? ['K', 'Q'] : ['k', 'q'];
      // کوتاه
      if (pos.castling.includes(rights[0])) {
        const rook = squareToIndex((piece.color === 'w' ? 'h' : 'h') + homeRank);
        if (pos.board[rook] && pos.board[rook].type === 'r' && pos.board[rook].color === piece.color) {
          const f1 = squareToIndex('f' + homeRank);
          const g1 = squareToIndex('g' + homeRank);
          if (!pos.board[f1] && !pos.board[g1]) {
            const np1 = { ...pos, board: swapBoard(pos.board, from, f1), turn: piece.color };
            if (!isSquareAttacked(np1, f1, piece.color === 'w' ? 'b' : 'w')) {
              pushIfLegal(pos, from, g1, null, out);
            }
          }
        }
      }
      // بلند
      if (pos.castling.includes(rights[1])) {
        const rook = squareToIndex('a' + homeRank);
        if (pos.board[rook] && pos.board[rook].type === 'r' && pos.board[rook].color === piece.color) {
          const d1 = squareToIndex('d' + homeRank);
          const c1 = squareToIndex('c' + homeRank);
          const b1 = squareToIndex('b' + homeRank);
          if (!pos.board[d1] && !pos.board[c1] && !pos.board[b1]) {
            const np1 = { ...pos, board: swapBoard(pos.board, from, d1), turn: piece.color };
            if (!isSquareAttacked(np1, d1, piece.color === 'w' ? 'b' : 'w')) {
              pushIfLegal(pos, from, c1, null, out);
            }
          }
        }
      }
    }
  }
  return out;
}

function swapBoard(board, a, b) {
  const nb = board.slice();
  nb[b] = nb[a];
  nb[a] = null;
  return nb;
}

export function generateLegalMoves(pos) {
  const out = [];
  for (let i = 0; i < 64; i++) {
    const p = pos.board[i];
    if (p && p.color === pos.turn) out.push(...legalMovesFrom(pos, i));
  }
  return out;
}

export function isCheckmate(pos) {
  return isInCheck(pos) && generateLegalMoves(pos).length === 0;
}
export function isStalemate(pos) {
  return !isInCheck(pos) && generateLegalMoves(pos).length === 0;
}

export function moveToUci(move) {
  return indexToSquare(move.from) + indexToSquare(move.to) + (move.promotion ?? '');
}

/**
 * اعمال حرکت قانونی — position جدید برمی‌گرداند (immutable).
 * flags را برای مصرف‌کننده‌ها در move ثبت می‌کند: {castle:'k'|'q'|null, ep:boolean, double:boolean}
 */
export function applyMove(pos, move) {
  const mover = pos.board[move.from];
  if (!mover) throw new Error('حرکت بدون مهره');
  const captured = pos.board[move.to];
  const isPawn = mover.type === 'p';
  const flags = { castle: null, ep: false, double: false };

  const nb = pos.board.slice();
  nb[move.from] = null;
  nb[move.to] = move.promotion ? { type: move.promotion, color: mover.color } : mover;

  // قلبه: جابه‌جایی رخ
  const homeRank = mover.color === 'w' ? 1 : 8;
  if (mover.type === 'k' && Math.abs(fileOf(move.to) - fileOf(move.from)) === 2) {
    if (fileOf(move.to) === 6) {
      nb[squareToIndex('f' + homeRank)] = nb[squareToIndex('h' + homeRank)];
      nb[squareToIndex('h' + homeRank)] = null;
      flags.castle = 'k';
    } else {
      nb[squareToIndex('d' + homeRank)] = nb[squareToIndex('a' + homeRank)];
      nb[squareToIndex('a' + homeRank)] = null;
      flags.castle = 'q';
    }
  }

  // آن‌پاسان: پیاده گرفتن خانه خالی
  if (isPawn && !captured && fileOf(move.to) !== fileOf(move.from) && pos.ep === move.to) {
    const capIdx = (8 - rankOf(move.from)) * 8 + fileOf(move.to);
    nb[capIdx] = null;
    flags.ep = true;
  }

  // حقوق قلبه
  let castling = pos.castling;
  const clear = (chars) => {
    for (const c of chars) castling = castling.replace(c, '');
  };
  if (mover.type === 'k') clear(mover.color === 'w' ? ['K', 'Q'] : ['k', 'q']);
  for (const sq of [move.from, move.to]) {
    if (sq === squareToIndex('a1')) clear(['Q']);
    if (sq === squareToIndex('h1')) clear(['K']);
    if (sq === squareToIndex('a8')) clear(['q']);
    if (sq === squareToIndex('h8')) clear(['k']);
  }

  // خانه آن‌پاسان جدید
  let ep = null;
  if (isPawn && Math.abs(rankOf(move.to) - rankOf(move.from)) === 2) {
    ep = (8 - (rankOf(move.from) + rankOf(move.to)) / 2) * 8 + fileOf(move.from);
    flags.double = true;
  }

  return {
    board: nb,
    turn: mover.color === 'w' ? 'b' : 'w',
    castling,
    ep,
    halfmove: isPawn || captured ? 0 : pos.halfmove + 1,
    fullmove: mover.color === 'b' ? pos.fullmove + 1 : pos.fullmove,
    lastMove: { move, flags, captured: captured ?? null },
  };
}

/**
 * حل SAN به حرکت قانونی در وضعیت فعلی. suffixهای +/#/!? نادیده گرفته می‌شوند.
 * SAN نامعتبر/غیرقابل‌حل → null (PGN خراب).
 */
export function sanToMove(pos, sanInput) {
  let san = sanInput.trim().replace(/[+#!?]+$/, '').replace(/e\.p\.?$/i, '');
  const legal = generateLegalMoves(pos);

  // قلبه
  if (/^(O-O-O|0-0-0)$/.test(san)) {
    return (
      legal.find((m) => pos.board[m.from]?.type === 'k' && fileOf(m.to) === 2) ?? null
    );
  }
  if (/^(O-O|0-0)$/.test(san)) {
    return (
      legal.find((m) => pos.board[m.from]?.type === 'k' && fileOf(m.to) === 6) ?? null
    );
  }

  const m = null; // پارس رویه‌ای در ادامه (regex ساده SAN مبهم‌سازی را می‌بلعد)
  void m;
  // ارتقا
  let promotion = null;
  const pm = san.match(/=([QRBN])$/);
  if (pm) {
    promotion = pm[1].toLowerCase();
    san = san.slice(0, pm.index);
  }
  // خانه هدف: دو نویسه آخر
  if (!/^[a-h][1-8]$/.test(san.slice(-2))) return null;
  const target = squareToIndex(san.slice(-2));
  if (target < 0) return null;
  let from = san.slice(0, -2);
  if (from.endsWith('x')) from = from.slice(0, -1);

  let pieceType = 'p';
  let fromFile = null;
  let fromRank = null;
  if (from === '') {
    // پیاده پیشروی بدون مبهم‌سازی
  } else if (/^[KQRBN]$/.test(from)) {
    pieceType = from.toLowerCase();
  } else if (/^[KQRBN][a-h]$/.test(from)) {
    pieceType = from[0].toLowerCase();
    fromFile = from.charCodeAt(1) - 97;
  } else if (/^[KQRBN][1-8]$/.test(from)) {
    pieceType = from[0].toLowerCase();
    fromRank = Number(from[1]);
  } else if (/^[KQRBN][a-h][1-8]$/.test(from)) {
    pieceType = from[0].toLowerCase();
    fromFile = from.charCodeAt(1) - 97;
    fromRank = Number(from[2]);
  } else if (/^[a-h]$/.test(from)) {
    fromFile = from.charCodeAt(0) - 97;
  } else if (/^[a-h][1-8]$/.test(from)) {
    fromFile = from.charCodeAt(0) - 97;
    fromRank = Number(from[1]);
  } else {
    return null;
  }

  const candidates = legal.filter((mv) => {
    const p = pos.board[mv.from];
    if (!p || p.type !== pieceType) return false;
    if (mv.to !== target) return false;
    if (fromFile !== null && fileOf(mv.from) !== fromFile) return false;
    if (fromRank !== null && rankOf(mv.from) !== fromRank) return false;
    if (promotion && mv.promotion !== promotion) return false;
    return true;
  });
  if (candidates.length !== 1) return null;
  return candidates[0];
}
