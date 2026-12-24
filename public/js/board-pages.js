/* ═══════════════════════════════════════════════════════════════
   ♟️ ChessHub — board-pages.js | «ایجاد صفحه» — تختهٔ جاسازیشدنی در محتوا
   ─────────────────────────────────────────────────────────────
   • دکمهٔ «ایجاد صفحه» در ویرایشگر همکاری (کنار «جدول») یک بلوک تختهٔ
     تعاملی داخل محتوای درس/مقاله می‌سازد.
   • هر بلوک: چینش دستی مهره‌ها + بازی حرکات یا «فقط عکس» — و
     «تنظیمات صفحه» (رنگ صفحه + ست مهره + کپشن) برای هر بلوک جداگانه.
   • نمایش: صفحه همیشه از «حرکت آخر» باز می‌شود و با عقب/پخش/جلو
     قدم‌به‌قدم به چینش اولیهٔ سازنده می‌رسد.
   • رندر مستقل (بدون chessground): خانه‌ها با grid و مهره‌ها با
     درصدموقعیت‌دهی — ضدِ باگ تغییر اندازه در WebView.
   API: BoardPages.hydrate(root?) | BoardPages.openBuilder(onInsert)
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  if (window.BoardPages) return;

  var BOARD_THEMES = [
    { k: 'start', n: 'کلاسیک (پیش‌فرض)', l: '#f0d9b5', d: '#b58863' },
    { k: 'wood', n: 'چوبی', l: '#e8d0aa', d: '#a3763e' },
    { k: 'walnut', n: 'گردویی', l: '#e3cfa6', d: '#7d5230' },
    { k: 'green', n: 'چمنی', l: '#eae2cf', d: '#6f8f53' },
    { k: 'ocean', n: 'اقیانوسی', l: '#dfeff2', d: '#4a7a8c' },
    { k: 'sky', n: 'آسمانی', l: '#e6eff8', d: '#7ba2c7' },
    { k: 'slate', n: 'سنگی', l: '#dfe1e2', d: '#7d8a96' },
    { k: 'dark', n: 'شبانه', l: '#9aa7b5', d: '#46505e' }
  ];
  var PIECE_SETS = [
    'neo', 'wood', 'tournament', 'club', 'light', 'glass', 'metal',
    'marble', 'ocean', 'sky', 'icy_sea', 'graffiti', 'lolz', 'tigers', 'ca09k', 'g08ph'
  ];
  var GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

  function themeOf(k) {
    for (var i = 0; i < BOARD_THEMES.length; i++) if (BOARD_THEMES[i].k === k) return BOARD_THEMES[i];
    return BOARD_THEMES[0];
  }
  function pieceUrl(set, code) {
    return '/images/pieces/' + set + '/' + code + '.png';
  }
  function startFen() {
    return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  }
  function fenToCells(placement) {
    var cells = [], rows = String(placement || '8/8/8/8/8/8/8/8').split('/');
    for (var r = 0; r < 8; r++) {
      var row = rows[r] || '8', col = 0;
      for (var i = 0; i < row.length; i++) {
        var ch = row[i];
        if (ch >= '1' && ch <= '8') {
          for (var e = 0; e < +ch; e++) cells.push('');
          col += +ch;
        } else { cells.push(col < 8 ? ch : ''); col++; }
      }
    }
    while (cells.length < 64) cells.push('');
    return cells;
  }
  function cellsToFen(cells) {
    var rows = [];
    for (var r = 0; r < 8; r++) {
      var s = '', empty = 0;
      for (var c = 0; c < 8; c++) {
        var v = cells[r * 8 + c];
        if (v) { if (empty) { s += empty; empty = 0; } s += v; }
        else empty++;
      }
      if (empty) s += empty;
      rows.push(s || '8');
    }
    return rows.join('/');
  }
  function escHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escAttrJson(obj) {
    return escHtml(JSON.stringify(obj));
  }
  function unEscAttr(s) {
    var t = document.createElement('textarea');
    t.innerHTML = String(s || '');
    return t.value;
  }

  var CSS = [
    '.ch-page{margin:.6rem 0}',
    '.ch-page-box{max-width:440px;margin:0 auto;border:1px solid rgba(125,140,160,.28);border-radius:14px;overflow:hidden;background:#fff}',
    '.ch-board{display:grid;grid-template-columns:repeat(8,1fr);direction:ltr;border-radius:10px;overflow:hidden;touch-action:manipulation;user-select:none}',
    '.ch-sq{position:relative;aspect-ratio:1/1;display:flex;align-items:center;justify-content:center}',
    '.ch-sq .ch-pc{width:88%;height:88%;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:2}',
    '.ch-sq .ch-pc img{max-width:100%;max-height:100%;filter:drop-shadow(0 1px 1px rgba(0,0,0,.25))}',
    '.ch-sq.sel{outline:3px solid #2c7da0;outline-offset:-3px;z-index:3}',
    '.ch-sq.dst::after{content:"";position:absolute;inset:0;background:rgba(44,125,160,.28);border-radius:50%;margin:31%;z-index:1}',
    '.ch-cap{padding:.45rem .8rem;font-size:.82rem;color:#475569;text-align:center;background:#f8fafc;border-top:1px solid rgba(125,140,160,.2)}',
    '.ch-ctl{display:flex;align-items:center;justify-content:center;gap:.4rem;padding:.5rem;background:#f1f5f9;border-top:1px solid rgba(125,140,160,.2);direction:ltr}',
    '.ch-ctl button{border:1px solid rgba(125,140,160,.35);background:#fff;border-radius:9px;min-width:2.1rem;height:2.1rem;cursor:pointer;font-size:.85rem;color:#1a202c;display:inline-flex;align-items:center;justify-content:center}',
    '.ch-ctl button.primary{background:#2c7da0;border-color:#2c7da0;color:#fff}',
    '.ch-ctl .ch-count{font-size:.78rem;color:#64748b;min-width:4.6rem;text-align:center}',
    '.ch-board-picker{cursor:pointer}',
    '@media (max-width:480px){.ch-page-box{max-width:100%}}',
    '.bp-modal{position:fixed;inset:0;z-index:2200;background:rgba(10,20,35,.55);display:none;align-items:center;justify-content:center;padding:1rem}',
    '.bp-modal.open{display:flex}',
    '.bp-box{width:min(760px,100%);max-height:94vh;overflow:auto;background:#fff;border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.35)}',
    '.bp-head{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.9rem 1.2rem;border-bottom:1px solid #e2e8f0;position:sticky;top:0;background:#fff;z-index:2}',
    '.bp-head h3{margin:0;font-size:1.02rem}',
    '.bp-head button{border:1px solid #e2e8f0;background:#fff;border-radius:10px;padding:.35rem .9rem;cursor:pointer;font-weight:700;font-family:inherit}',
    '.bp-body{display:grid;grid-template-columns:auto 1fr;gap:1rem;padding:1rem 1.2rem}',
    '.bp-bwrap{max-width:340px}',
    '.bp-side{display:flex;flex-direction:column;gap:.8rem;min-width:0}',
    '.bp-tabs{display:flex;gap:.4rem}',
    '.bp-tabs button{flex:1;border:1px solid #e2e8f0;background:#f8fafc;border-radius:10px;padding:.5rem;cursor:pointer;font-weight:800;font-family:inherit;font-size:.85rem}',
    '.bp-tabs button.on{background:#2c7da0;color:#fff;border-color:#2c7da0}',
    '.bp-pal{display:grid;grid-template-columns:repeat(7,1fr);gap:.3rem;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:.5rem}',
    '.bp-pal button{border:1px solid #e2e8f0;background:#fff;border-radius:8px;aspect-ratio:1/1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:2px}',
    '.bp-pal button.on{outline:3px solid #2c7da0}',
    '.bp-pal button img{max-width:88%;max-height:88%}',
    '.bp-pal button span{font-size:1.5rem}',
    '.bp-row{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;font-size:.85rem}',
    '.bp-row label{font-weight:700;color:#334155}',
    '.bp-row select,.bp-row input{border:1px solid #cbd5e1;border-radius:9px;padding:.4rem .6rem;font-family:inherit;font-size:.85rem;max-width:100%}',
    '.bp-movelist{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:.5rem .7rem;font-size:.8rem;color:#334155;max-height:5.2rem;overflow:auto;direction:ltr;text-align:left}',
    '.bp-foot{display:flex;gap:.5rem;justify-content:flex-start;flex-wrap:wrap;padding:0 1.2rem 1.1rem}',
    '.bp-foot button{border:1px solid #e2e8f0;background:#fff;border-radius:11px;padding:.6rem 1rem;cursor:pointer;font-weight:800;font-family:inherit;font-size:.85rem}',
    '.bp-foot button.primary{background:#2c7da0;color:#fff;border-color:#2c7da0}',
    '.bp-foot button.ghost{background:#f1f5f9}',
    '.bp-hint{font-size:.76rem;color:#64748b;line-height:1.9;margin:0}',
    '@media (max-width:620px){.bp-body{grid-template-columns:1fr}.bp-bwrap{max-width:100%}}'
  ].join('\n');

  function injectCss() {
    if (document.getElementById('ch-page-css')) return;
    var s = document.createElement('style');
    s.id = 'ch-page-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function makePiece(v, set) {
    var pc = document.createElement('span');
    pc.className = 'ch-pc';
    var img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.onerror = function () {
      var g = document.createElement('span');
      var t = this.src.slice(-6, -4);
      g.textContent = GLYPHS[t[1]] || '?';
      g.style.color = t[0] === 'w' ? '#fff' : '#1c1c1c';
      g.style.textShadow = t[0] === 'w' ? '0 0 2px #444, 0 1px 3px rgba(0,0,0,.4)' : '0 0 2px #000';
      g.style.fontSize = '1.6em';
      this.replaceWith(g);
    };
    var code = (v === v.toUpperCase() ? 'w' : 'b') + v.toLowerCase();
    img.src = pieceUrl(set, code);
    pc.appendChild(img);
    return pc;
  }

  function buildBoardEl(cells, theme, set) {
    var b = document.createElement('div');
    b.className = 'ch-board';
    for (var i = 0; i < 64; i++) {
      var sq = document.createElement('div');
      var r = Math.floor(i / 8), c = i % 8;
      sq.className = 'ch-sq';
      sq.style.background = (r + c) % 2 === 0 ? theme.l : theme.d;
      sq.dataset.i = i;
      if (cells[i]) sq.appendChild(makePiece(cells[i], set));
      b.appendChild(sq);
    }
    return b;
  }
  function fillBoard(board, placement, theme, set) {
    var fresh = fenToCells(placement);
    for (var i = 0; i < 64; i++) {
      var sq = board.children[i];
      var old = sq.querySelector('.ch-pc');
      if (old) old.remove();
      sq.style.background = (Math.floor(i / 8) + (i % 8)) % 2 === 0 ? theme.l : theme.d;
      if (fresh[i]) sq.appendChild(makePiece(fresh[i], set));
    }
  }

  /* ═══════ نمایش بلوک (عقب / پخش / جلو — شروع از حرکت آخر) ═══════ */
  function renderBlock(host, cfg) {
    var theme = themeOf(cfg.b);
    var set = PIECE_SETS.indexOf(cfg.p) >= 0 ? cfg.p : 'neo';
    var fens = [cfg.s || cfg.fen];
    (cfg.m || []).forEach(function (mv) { if (mv && mv[2]) fens.push(mv[2]); });
    if (!fens[fens.length - 1]) fens[fens.length - 1] = cfg.fen;
    var idx = fens.length - 1; /* همیشه از حرکت آخر */
    var auto = null;

    var box = document.createElement('div');
    box.className = 'ch-page-box';
    var board = buildBoardEl(fenToCells(fens[idx].split(' ')[0]), theme, set);
    box.appendChild(board);

    if (!cfg.st) {
      var ctl = document.createElement('div');
      ctl.className = 'ch-ctl';
      ctl.innerHTML =
        '<button type="button" data-a="first" title="اول"><i class="fas fa-fast-backward"></i></button>' +
        '<button type="button" data-a="back" title="عقب"><i class="fas fa-step-backward"></i></button>' +
        '<button type="button" class="primary" data-a="play" title="پخش"><i class="fas fa-play"></i></button>' +
        '<button type="button" data-a="fwd" title="جلو"><i class="fas fa-step-forward"></i></button>' +
        '<button type="button" data-a="last" title="آخر"><i class="fas fa-fast-forward"></i></button>' +
        '<span class="ch-count"></span>';
      var count = ctl.querySelector('.ch-count');
      var playBtn = ctl.querySelector('[data-a="play"]');
      function show() {
        fillBoard(board, fens[idx].split(' ')[0], themeOf(cfg.b), set);
        count.textContent = idx + '/' + (fens.length - 1);
        playBtn.innerHTML = auto
          ? '<i class="fas fa-pause"></i>'
          : '<i class="fas fa-play"></i>';
      }
      function stop() { if (auto) { clearInterval(auto); auto = null; show(); } }
      function go(n) { stop(); idx = Math.max(0, Math.min(fens.length - 1, n)); show(); }
      ctl.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-a]');
        if (!btn) return;
        var a = btn.dataset.a;
        if (a === 'first') go(0);
        else if (a === 'back') go(idx - 1);
        else if (a === 'fwd') go(idx + 1);
        else if (a === 'last') go(fens.length - 1);
        else if (a === 'play') {
          if (auto) { stop(); return; }
          if (idx <= 0) idx = fens.length - 1;
          auto = setInterval(function () {
            if (idx <= 0) { stop(); return; }
            idx--;
            show();
          }, 1100);
          show();
        }
      });
      box.appendChild(ctl);
      show();
    }
    if (cfg.cap) {
      var cap = document.createElement('div');
      cap.className = 'ch-cap';
      cap.textContent = cfg.cap;
      box.appendChild(cap);
    }
    host.appendChild(box);
  }

  /* ═══════ مودال سازنده ═══════ */
  function toastMsg(m) {
    try {
      var el = document.createElement('div');
      el.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2300;font:13px/1.8 Tahoma,sans-serif;padding:10px 18px;border-radius:10px;background:#1d3557;color:#fff;direction:rtl';
      el.textContent = m;
      document.documentElement.appendChild(el);
      setTimeout(function () { el.remove(); }, 3200);
    } catch (e) {}
  }
  function ensureChess(cb) {
    if (window.Chess) return cb();
    var s = document.createElement('script');
    s.src = '/lib/chess.min.js';
    s.onload = cb;
    s.onerror = function () { toastMsg('کتابخانهٔ شطرنج لود نشد — فقط چینش در دسترس است'); cb(); };
    document.head.appendChild(s);
  }

  function openBuilder(onInsert) {
    injectCss();
    ensureChess(function () {
      var ov = document.getElementById('bpModal');
      if (ov) ov.remove();
      ov = document.createElement('div');
      ov.id = 'bpModal';
      ov.className = 'bp-modal';
      ov.innerHTML =
        '<div class="bp-box">' +
          '<div class="bp-head"><h3><i class="fas fa-chess-board"></i> ایجاد صفحه</h3><button type="button" id="bpClose">بستن</button></div>' +
          '<div class="bp-body">' +
            '<div class="bp-bwrap" id="bpBoardWrap"></div>' +
            '<div class="bp-side">' +
              '<div class="bp-tabs"><button type="button" id="bpTabPlace" class="on">چینش مهره</button><button type="button" id="bpTabMoves">حرکت‌ها</button></div>' +
              '<div class="bp-pal" id="bpPal"></div>' +
              '<p class="bp-hint" id="bpHint"></p>' +
              '<div class="bp-movelist" id="bpMoves" hidden></div>' +
              '<div class="bp-row"><label>نوبت:</label><select id="bpTurn"><option value="w">سفید</option><option value="b">سیاه</option></select>' +
                '<button type="button" id="bpUndo" hidden style="border:1px solid #e2e8f0;background:#fff;border-radius:9px;padding:.35rem .7rem;cursor:pointer;font-family:inherit">برگردان آخرین حرکت</button></div>' +
              '<div class="bp-row"><label>تنظیمات صفحه — رنگ:</label><select id="bpBoard"></select><label>مهره:</label><select id="bpSet"></select></div>' +
              '<div class="bp-row"><label>کپشن:</label><input id="bpCap" type="text" placeholder="مثلاً: سیسیلی نایدروف — صفحهٔ اصلی" style="flex:1;min-width:160px" /></div>' +
            '</div>' +
          '</div>' +
          '<div class="bp-foot">' +
            '<button type="button" class="primary" id="bpInsPage"><i class="fas fa-cube"></i> درج صفحهٔ تعاملی</button>' +
            '<button type="button" id="bpInsPic"><i class="fas fa-image"></i> درج فقط عکس</button>' +
            '<button type="button" class="ghost" id="bpReset"><i class="fas fa-rotate-left"></i> شروع موقعیت</button>' +
            '<button type="button" class="ghost" id="bpClear"><i class="fas fa-eraser"></i> صفحهٔ خالی</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(ov);

      var S = {
        mode: 'place', sel: 'wp', cells: fenToCells(startFen()),
        turn: 'w', moves: [], from: null, startPlacement: startFen()
      };
      var wrapEl = ov.querySelector('#bpBoardWrap');
      var palEl = ov.querySelector('#bpPal');
      var movesEl = ov.querySelector('#bpMoves');
      var hintEl = ov.querySelector('#bpHint');
      var undoBtn = ov.querySelector('#bpUndo');
      var turnSel = ov.querySelector('#bpTurn');
      var boardSel = ov.querySelector('#bpBoard');
      var setSel = ov.querySelector('#bpSet');

      BOARD_THEMES.forEach(function (t) {
        var o = document.createElement('option');
        o.value = t.k;
        o.textContent = t.n;
        boardSel.appendChild(o);
      });
      PIECE_SETS.forEach(function (k) {
        var o = document.createElement('option');
        o.value = k;
        o.textContent = k;
        setSel.appendChild(o);
      });
      boardSel.value = 'start';
      setSel.value = 'neo';

      var PALETTE = ['wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'bp', 'bn', 'bb', 'br', 'bq', 'bk', 'del'];
      function palSet() { return PIECE_SETS.indexOf(setSel.value) >= 0 ? setSel.value : 'neo'; }
      function buildPal() {
        palEl.innerHTML = '';
        PALETTE.forEach(function (code) {
          var b = document.createElement('button');
          b.type = 'button';
          b.dataset.code = code;
          if (code === 'del') {
            b.innerHTML = '<span style="font-size:1.2rem">🗑</span>';
            b.title = 'پاک‌کردن خانه';
          } else {
            b.appendChild(makePiece(code[0] === 'w' ? code[1].toUpperCase() : code[1], palSet()));
          }
          palEl.appendChild(b);
        });
        markPal();
      }
      function markPal() {
        palEl.querySelectorAll('button').forEach(function (b) {
          b.classList.toggle('on', b.dataset.code === S.sel);
        });
      }
      function redrawBuilder() {
        wrapEl.innerHTML = '';
        var b = buildBoardEl(S.cells, themeOf(boardSel.value), palSet());
        b.classList.add('ch-board-picker');
        b.addEventListener('click', onSqClick);
        wrapEl.appendChild(b);
      }
      function idxToName(i) { return String.fromCharCode(97 + (i % 8)) + (8 - Math.floor(i / 8)); }
      function nameToIdx(n) { return (8 - (+n[1])) * 8 + (n.charCodeAt(0) - 97); }
      function refreshMoves() {
        if (!S.moves.length) { movesEl.hidden = true; undoBtn.hidden = true; return; }
        movesEl.hidden = false;
        undoBtn.hidden = false;
        movesEl.textContent = S.moves.map(function (m, i2) { return (i2 + 1) + '. ' + m[1]; }).join('   ');
      }
      function clearMarks() {
        wrapEl.querySelectorAll('.ch-sq.sel, .ch-sq.dst').forEach(function (x) {
          x.classList.remove('sel', 'dst');
        });
      }
      function onSqClick(ev) {
        var sq = ev.target.closest('.ch-sq');
        if (!sq) return;
        var i = +sq.dataset.i;
        if (S.mode === 'place') {
          if (S.sel === 'del') S.cells[i] = '';
          else S.cells[i] = S.sel[0] === 'w' ? S.sel[1].toUpperCase() : S.sel[1];
          redrawBuilder();
          return;
        }
        if (!window.Chess) { toastMsg('کتابخانهٔ شطرنج در دسترس نیست'); return; }
        if (S.from != null) {
          var from = S.from;
          clearMarks();
          S.from = null;
          if (from === i) return;
          var g2 = new Chess();
          g2.load(cellsToFen(S.cells) + ' ' + S.turn + ' - - 0 1');
          var mv = g2.move({ from: idxToName(from), to: idxToName(i), promotion: 'q' });
          if (!mv) { toastMsg('این حرکت مجاز نیست'); redrawBuilder(); return; }
          S.moves.push([mv.from + mv.to + (mv.promotion || ''), mv.san, g2.fen()]);
          S.cells = fenToCells(g2.fen().split(' ')[0]);
          S.turn = g2.turn();
          turnSel.value = S.turn;
          redrawBuilder();
          refreshMoves();
          return;
        }
        var v = S.cells[i];
        if (!v) return;
        if ((v === v.toUpperCase() ? 'w' : 'b') !== S.turn) {
          toastMsg('نوبتِ «' + (S.turn === 'w' ? 'سفید' : 'سیاه') + '» است');
          return;
        }
        sq.classList.add('sel');
        S.from = i;
        try {
          var g = new Chess();
          g.load(cellsToFen(S.cells) + ' ' + S.turn + ' - - 0 1');
          var board = wrapEl.querySelector('.ch-board');
          g.moves({ square: idxToName(i), verbose: true }).forEach(function (m) {
            var t = nameToIdx(m.to);
            if (t >= 0 && board.children[t]) board.children[t].classList.add('dst');
          });
        } catch (e) {}
      }
      function setMode(m) {
        S.mode = m;
        S.from = null;
        ov.querySelector('#bpTabPlace').classList.toggle('on', m === 'place');
        ov.querySelector('#bpTabMoves').classList.toggle('on', m === 'moves');
        movesEl.hidden = m !== 'moves' || !S.moves.length;
        undoBtn.hidden = m !== 'moves';
        hintEl.textContent = m === 'place'
          ? 'مهره را از جعبه انتخاب کن و روی خانه بزن. «حذف» = پاک‌کردن خانه، «شروع موقعیت» = چیدمان اولیه، «صفحهٔ خالی» = از صفر.'
          : 'از موقعیتِ فعلی حرکت‌ها را با کلیک (مبدأ ← مقصد) بساز — مثلاً حرکات سیسیلی نایدروف. صفحهٔ ساخته‌شده همیشه از حرکت آخر باز می‌شود.';
        redrawBuilder();
      }

      palEl.addEventListener('click', function (ev) {
        var b = ev.target.closest('button');
        if (!b) return;
        S.sel = b.dataset.code;
        markPal();
        if (S.mode !== 'place') setMode('place');
      });
      boardSel.addEventListener('change', redrawBuilder);
      setSel.addEventListener('change', function () { buildPal(); redrawBuilder(); });
      turnSel.addEventListener('change', function () { S.turn = turnSel.value; });
      undoBtn.addEventListener('click', function () {
        if (!S.moves.length) return;
        S.moves.pop();
        var fen = (S.moves.length ? S.moves[S.moves.length - 1][2] : (S.startPlacement + ' w - - 0 1'));
        var g = new Chess();
        if (g.load(fen)) {
          S.cells = fenToCells(g.fen().split(' ')[0]);
          S.turn = g.turn();
        }
        turnSel.value = S.turn;
        redrawBuilder();
        refreshMoves();
      });
      ov.querySelector('#bpReset').addEventListener('click', function () {
        S.cells = fenToCells(startFen());
        S.moves = [];
        S.turn = 'w';
        turnSel.value = 'w';
        redrawBuilder();
        refreshMoves();
      });
      ov.querySelector('#bpClear').addEventListener('click', function () {
        S.cells = fenToCells('8/8/8/8/8/8/8/8');
        S.moves = [];
        S.turn = 'w';
        turnSel.value = 'w';
        redrawBuilder();
        refreshMoves();
      });
      ov.querySelector('#bpClose').addEventListener('click', function () { ov.classList.remove('open'); });
      ov.addEventListener('click', function (ev) { if (ev.target === ov) ov.classList.remove('open'); });

      function currentCfg(st) {
        return {
          fen: cellsToFen(S.cells) + ' ' + S.turn + ' - - 0 1',
          s: S.startPlacement + ' w - - 0 1',
          m: S.moves,
          b: boardSel.value,
          p: palSet(),
          cap: (ov.querySelector('#bpCap').value || '').trim(),
          st: st ? 1 : 0
        };
      }
      ov.querySelector('#bpInsPage').addEventListener('click', function () {
        var html = '<div class="ch-page" data-cfg="' + escAttrJson(currentCfg(false)) + '"></div>';
        ov.classList.remove('open');
        onInsert(html);
      });
      ov.querySelector('#bpInsPic').addEventListener('click', function () {
        var html = '<div class="ch-page" data-cfg="' + escAttrJson(currentCfg(true)) + '"></div>';
        ov.classList.remove('open');
        onInsert(html);
      });

      buildPal();
      setMode('place');
      ov.classList.add('open');
      var caps = ov.querySelector('#bpCap');
      if (caps) caps.value = '';
    });
  }

  /* ═══════ آب‌رسانی خودکار — بلوک‌ها در هر صفحه‌ای رندر می‌شوند ═══════ */
  function hydrate(root) {
    injectCss();
    var scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('.ch-page[data-cfg]').forEach(function (el) {
      if (el.dataset.chReady) return;
      el.dataset.chReady = '1';
      var cfg;
      try { cfg = JSON.parse(unEscAttr(el.dataset.cfg)); } catch (e) { return; }
      if (!cfg || !cfg.fen) return;
      el.innerHTML = '';
      try { renderBlock(el, cfg); } catch (e) { el.textContent = ''; }
    });
  }
  function startObserver() {
    var t = null;
    var mo = new MutationObserver(function () {
      if (t) return;
      t = setTimeout(function () { t = null; hydrate(document); }, 120);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }
  function boot() {
    hydrate(document);
    startObserver();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.BoardPages = {
    hydrate: hydrate,
    openBuilder: openBuilder,
    themes: BOARD_THEMES,
    sets: PIECE_SETS
  };
})();
