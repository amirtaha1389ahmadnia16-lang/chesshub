/**
 * ♟️ ChessHub — ابزارهای مشترک تخته (برگرفته از js/script.js مخزن اصلی)
 * نسخه سبک برای صفحات پازل: تصاویر مهره از assets/img/pieces/<code>.png
 * (عکس‌ها / مهره‌ها / اسم نوع مهره) + مودال ترفیع پیاده مشترک سایت.
 */
(function () {
  'use strict';

  const ChessUtils = {
    // 12 مهره — مسیر: assets/img/pieces/<کد رنگ+نوع>.png
    pieceCodes: {
      wk: 'wk.png', wq: 'wq.png', wr: 'wr.png', wb: 'wb.png',
      wn: 'wn.png', wp: 'wp.png', bk: 'bk.png', bq: 'bq.png',
      br: 'br.png', bb: 'bb.png', bn: 'bn.png', bp: 'bp.png',
    },

    // گلیف یونیکد برای وقتی تصویر مهره موجود نیست
    GLYPHS: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },

    PIECE_DIR: '/assets/img/pieces/',
    _pieceImages: {},
    _errors: {},
    _loadedPieces: false,

    // پیش‌بارگذاری هر 12 مهره — اگر 404 خورد فالبک یونیکد استفاده می‌شود
    loadPieces() {
      return new Promise((resolve) => {
        if (this._loadedPieces) {
          resolve();
          return;
        }
        const entries = Object.entries(this.pieceCodes);
        let loaded = 0;
        const done = () => {
          loaded++;
          if (loaded === entries.length) {
            this._loadedPieces = true;
            resolve();
          }
        };
        if (!entries.length) {
          this._loadedPieces = true;
          resolve();
          return;
        }
        entries.forEach(([key, filename]) => {
          const img = new Image();
          img.onload = done;
          img.onerror = () => {
            this._errors[key] = true;
            done();
          };
          img.src = this.PIECE_DIR + filename;
          this._pieceImages[key] = img;
        });
      });
    },

    // تصویر مهره — اگر فایل موجود نباشد null برمی‌گرداند (فالبک گلیف)
    getPieceImage(key) {
      if (this._errors[key]) return null;
      return this._pieceImages[key] || null;
    },

    /* ---------- مودال ترفیع پیاده — یک نمونهٔ سراسری ---------- */
    _initPromotionModal() {
      if (this._promotionModal) return;
      const modal = document.createElement('div');
      modal.id = 'promotionModal';
      modal.innerHTML =
        '<div class="promotion-card">' +
        '<div class="promotion-title"><i class="fas fa-crown"></i> ارتقای پیاده — مهره را انتخاب کن</div>' +
        '<div class="promotion-options"></div>' +
        '</div>';
      document.body.appendChild(modal);
      this._promotionModal = modal;
    },

    showPromotion(color, callback) {
      this._initPromotionModal();
      this._promotionCallback = callback;
      const optionsDiv = this._promotionModal.querySelector('.promotion-options');
      optionsDiv.innerHTML = '';
      const pieces = [
        { type: 'q', name: 'وزیر' },
        { type: 'r', name: 'رخ' },
        { type: 'b', name: 'فیل' },
        { type: 'n', name: 'اسب' },
      ];
      const prefix = color === 'b' ? 'b' : 'w';
      pieces.forEach((piece) => {
        const btn = document.createElement('div');
        btn.className = 'promotion-option';
        // دیسک روشن پشت مهره — ظاهر حرفه‌ای و متمایز برای هر ۴ گزینه
        const disc = document.createElement('div');
        disc.className = 'piece-disc';
        const img = new Image();
        img.src = this.PIECE_DIR + prefix + piece.type + '.png';
        img.alt = piece.name;
        img.onerror = () => {
          const glyph = document.createElement('span');
          glyph.className = 'piece-glyph ' + prefix;
          glyph.textContent = this.GLYPHS[piece.type];
          img.replaceWith(glyph);
        };
        const label = document.createElement('span');
        label.textContent = piece.name;
        disc.appendChild(img);
        btn.appendChild(disc);
        btn.appendChild(label);
        btn.onclick = () => {
          const cb = this._promotionCallback;
          this.hidePromotion();
          if (cb) cb(piece.type);
        };
        optionsDiv.appendChild(btn);
      });
      this._promotionModal.classList.add('open');
    },

    hidePromotion() {
      if (this._promotionModal) {
        this._promotionModal.classList.remove('open');
        this._promotionModal.querySelector('.promotion-options').innerHTML = '';
      }
      this._promotionCallback = null;
    },

    // رقم فارسی
    toFa(v) {
      const FA = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
      return String(v); /* ارقام انگلیسی */
    },
  };

  window.ChessUtils = ChessUtils;
})();
