/* ============================================================
   ♛ ChessHub 2.0 — کامپوننت عمومی نمایش فهرست حرکات PGN
   ------------------------------------------------------------
   یک ساختار واحد برای همهٔ صفحاتی که فهرست PGN نشان می‌دهند:
   بازی با بات، مرور بازی، پایگاه بازی‌ها (و استایل هم‌سان درخت تحلیل)
   • هر ردیف: شماره حرکت | حرکت سفید | حرکت سیاه (جدول منظم)
   • ردیف‌های زبرا، Hover ظریف، هایلایت حرکت جاری
   • کلیک روی هر حرکت → onGoTo(ply) — صفحهٔ میزبان موقعیت را می‌سازد
   • اعداد انگلیسی، dir=ltr، tabular-nums (بدون پرش ارقام)
   ============================================================ */
(function () {
  "use strict";

  const PGNViewer = {
    /**
     * render(container, opts)
     * opts:
     *   moves       — آرایهٔ SAN همهٔ نیم‌حرکت‌ها ["e4","e5",…]
     *   currentPly  — تعداد نیم‌حرکت‌های «نمایش‌داده‌شده» (هایلایت ply فعلی)؛
     *                 null/0 = هیچ حرکتی انتخاب نیست
     *   moveClasses — { plyIndex: "cls1 cls2" } کلاس‌های اضافهٔ هر حرکت
     *   moveMeta    — { plyIndex: "html" } محتوای اضافهٔ داخل دکمهٔ حرکت
     *                 (مثلاً آیکون کیفیت در مرور بازی)
     *   showResult  — رشتهٔ نتیجهٔ استاندارد ("1-0" | "0-1" | "1/2-1/2") یا null
     *   onGoTo      — (plyIndex) => void  — کلیک روی حرکت
     *   emptyText   — متن وقتی حرکتی نیست
     */
    render(container, opts) {
      if (!container) return;
      opts = opts || {};
      const moves = Array.isArray(opts.moves) ? opts.moves : [];
      const currentPly = typeof opts.currentPly === "number" ? opts.currentPly : 0;
      const cls = opts.moveClasses || {};
      const meta = opts.moveMeta || {};
      const html = [];
      if (!moves.length) {
        html.push('<div class="pgn-empty">' + (opts.emptyText || "هنوز حرکتی ثبت نشده") + "</div>");
      } else {
        for (let i = 0; i < moves.length; i += 2) {
          const no = i / 2 + 1;
          const w = moves[i];
          const b = i + 1 < moves.length ? moves[i + 1] : "";
          html.push(
            '<div class="pgn-row">' +
            '<span class="pgn-num">' + no + '.</span>' +
            '<button type="button" class="pgn-move' + (currentPly === i + 1 ? " cur" : "") +
              (cls[i] ? " " + cls[i] : "") + '" data-ply="' + i + '">' +
              (meta[i] || "") + esc(w) + "</button>" +
            (b
              ? '<button type="button" class="pgn-move' + (currentPly === i + 2 ? " cur" : "") +
                (cls[i + 1] ? " " + cls[i + 1] : "") + '" data-ply="' + (i + 1) + '">' +
                (meta[i + 1] || "") + esc(b) + "</button>"
              : '<span class="pgn-move pgn-blank"></span>') +
            "</div>"
          );
        }
        if (opts.showResult && opts.showResult !== "*") {
          html.push('<div class="pgn-result">' + esc(opts.showResult) + "</div>");
        }
      }
      container.innerHTML = html.join("");
      container.classList.add("pgn-viewer");
      container.setAttribute("dir", "ltr");
      if (!container._pgnBound) {
        container._pgnBound = true;
        container.addEventListener("click", function (e) {
          const btn = e.target && e.target.closest ? e.target.closest(".pgn-move") : null;
          if (!btn || btn.classList.contains("pgn-blank") || !container._pgnOnGoTo) return;
          container._pgnOnGoTo(parseInt(btn.dataset.ply, 10));
        });
      }
      container._pgnOnGoTo = typeof opts.onGoTo === "function" ? opts.onGoTo : null;
      const cur = container.querySelector(".pgn-move.cur");
      if (cur) {
        // اسکرول فقط داخل خود فهرست حرکات — صفحهٔ کلی نباید بپرد (موبایل)
        let sc = cur.parentElement;
        while (sc && sc !== document.body) {
          const cs = getComputedStyle(sc);
          if (/(auto|scroll)/.test(cs.overflowY)) break;
          sc = sc.parentElement;
        }
        if (sc && sc !== document.body && sc.contains(cur)) {
          const cr = cur.getBoundingClientRect();
          const lr = sc.getBoundingClientRect();
          const target = sc.scrollTop + (cr.top - lr.top) - (lr.height - cr.height) / 2;
          sc.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
        } else if (cur.scrollIntoView) {
          try { cur.scrollIntoView({ block: "nearest" }); } catch (e) {}
        }
      }
    },

    /** استخراج SANها از متن PGN استاندارد (بدون chess.js — برای پیش‌نمایش) */
    movesFromPgn(pgnText) {
      let body = String(pgnText || "");
      body = body.replace(/\[[^\]]*\]\s*/g, " ");          // هدرها
      body = body.replace(/\{[^}]*\}/g, " ");              // کامنت‌ها
      body = body.replace(/;[^\n]*/g, " ");                // کامنت خطی
      body = body.replace(/\$\d+/g, " ");                  // NAG
      body = body.replace(/\([^()]*\)/g, " ");             // واریانت‌های ساده
      body = body.replace(/(\d+)\.(…|\.\.\.)?/g, " ");     // شماره حرکت‌ها
      return body.split(/[\s]+/).map(function (t) { return t.trim(); }).filter(function (t) {
        return t && t !== "*" && !/^(1-0|0-1|1\/2-1\/2)$/.test(t);
      });
    },
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  window.PGNViewer = PGNViewer;
})();
