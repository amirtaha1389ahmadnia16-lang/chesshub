# ChessHub — راهنمای به‌روزرسانی مخزن (v5.4)

## استخراج و پوش
۱) محتوای این زیپ را در «ریشهٔ مخزن» استخراج کن (همان‌جایی که render.yaml و server.js هستند).
   ساختار جدید این است و سرور جدید از همین می‌خواند:
       public/      ← همهٔ فایل‌های مرورگر (html/css/js/images/...)
       server/      ← ماژول‌های بک‌اند
       server.js    ← نقطهٔ ورود (npm start)
       render.yaml  ← تنظیم دیپلوی Render (healthCheckPath: /api/health)
       .github/workflows/keep-alive.yml  ← بیداربان هر ۱۰ دقیقه
۲) اگر هنوز فایل‌های تختِ نسخهٔ قدیمی در ریشهٔ مخزن هستند (analysis.html، css/، js/ و…)
   دیگر استفاده نمی‌شوند؛ حذفشان کن تا مخزن تمیز بماند.
۳) کامیت و پوش:
       git add -A
       git commit -m "ChessHub v5.4"
       git push origin main
۴) Render خودکار دیپلوی می‌کند؛ سلامت سرور از /api/health پاسخ می‌دهد.

## چیزهای تازهٔ v5.4
- پیش‌نمایش لاین تحلیل با رندرر مستقل (مهره‌ها همیشه فیکس)
- دکمهٔ ورود ضدکش و ضدخطا
- عدد نوار ارزیابی موبایل کامل
- «محتوا» جمع‌وجور در موبایل
- ستون پسورد واقعی کاربران در پنل ادمین (با چشم مخفی/آشکار)
- render.yaml + بیداربان + .gitignore از مخزن اصلی

────────────────────────────────────────
🔧 v5.6 — تنظیم سینک دادهٔ سرور به گیت‌هاب (یک‌بار):

۱) توکن بساز: GitHub → Settings → Developer settings →
   Personal access tokens (fine-grained) → Generate
   • Repository access: Only select repositories → chesshub
   • Permissions → Repository permissions → Contents: Read and write
۲) در Render → سرویس chesshub → Environment → دو متغیر اضافه کن:
   GITHUB_TOKEN = <توکن بالا>
   GITHUB_REPO  = amirtaha1389ahmadnia16-lang/chesshub
۳) Save — از دیپلوی بعد، هر تغییری در دادهٔ سرور (بازی‌ها، محتواها،
   حساب‌ها) خودکار به مخزن commit می‌شود و موقع بوت هم از مخزن برمی‌گردد.
   وضعیت را می‌توانی در پنل ادمین ببینی (sync/status) و push دستی بزنی.

نکته امنیتی: توکن را هرگز داخل کد یا README عمومی نگذار — فقط env.
اگر مخزن عمومی است و می‌خواهی accounts.json به گیت نرود:
   GITHUB_SYNC_ACCOUNTS = 0
