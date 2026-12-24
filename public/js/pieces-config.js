/* ============================================================
   ♟️ ChessHub | pieces-config.js — فایل اختصاصیِ مجموعه‌های مهره (فقط برای خودت)
   ------------------------------------------------------------
   ⚠️ این فایل هیچ چیزی به بازدیدکننده نشان نمی‌دهد — تنها راه
   انتخاب مجموعهٔ مهره = دستکاری همین لیست.

   ✍️ روش کار — فقط نامِ پوشه‌ها را بنویس:
       window.CHESSHUB_PIECE_FOLDERS = [
  "neo",
  "wood",
  "tournament",
  "club",
  "light",
  "glass",
  "metal",
  "marble",
  "ocean",
  "sky",
  "icy_sea",
  "graffiti",
  "lolz",
  "tigers",
  "ca09k",
  "g08ph"
];
     • هر نام = نام یک پوشهٔ داخل images/pieces/  (مثلاً images/pieces/alpha/)
     • اسمی که با هاور روی کارت مهره‌ها ظاهر می‌شود = «خود نام پوشه»
     • هر پوشه‌ای که اینجا باشد در سایت می‌آید؛ بقیه پوشه‌ها دیده
       نمی‌شوند — پس کنترل کامل با خودت است.
     • اگر لیست را خالی بگذاری، 9 مجموعهٔ پیش‌فرض سایت به کار می‌آیند.

   📝 نمونه — برای استفاده «//» ابتدای خطوط را بردار:
   window.CHESSHUB_PIECE_FOLDERS = [
     "alpha",
     "neo_wood",
     "my_new_set",
   ];

   ⚠️ نکته‌ها:
     • داخل هر پوشه تصاویر مهره‌ها با همین نام‌ها باشند:
         wk.png bk.png wq.png bq.png wr.png br.png wb.png bb.png
         wn.png bn.png wp.png bp.png
       (پیش‌نمایش کارت از wk.png و bk.png ساخته می‌شود)
     • نام تکراری نادیده گرفته می‌شود — خط اشتباه سایت را نمی‌شکند.
     • مجموعه‌های نسخه‌های قبل (custom-pieces.js) هم خودکار منتقل می‌شوند.
   ============================================================ */

window.CHESSHUB_PIECE_FOLDERS = [
  /* ⬇️ نام پوشه‌های مهرهٔ داخل images/pieces — هر خط یک مجموعه ⬇️ */
  "neo",
  "neo_wood",
  "light",
  "graffiti",
  "icy_sea",
  "glass",
  "lolz",
  "tournament",
  "club",
  "metal",
  "marble",
  "sky",
  "tigers",
  "ocean",
  "tournament",
  "wood",
  "ca09k",
  "g08ph",
];
