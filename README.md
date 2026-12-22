# ♟️ ChessHub

سایت شطرنج فارسی: پازل، Rush، بازی با ربات، تحلیل و مرور بازی با Stockfish، درس‌ها، گشایش‌ها، آخربازی‌ها، بانک بازی استادان و بازی آنلاین.
سرور بدون هیچ وابستگی npm است (فقط Node.js ≥ 22).

## اجرا
```bash
node server.js          # یا: npm start   → http://localhost:3000
npm test                # تست‌های پاک‌ساز HTML و تست یکپارچهٔ سرور (روی کپی موقت؛ دادهٔ واقعی دست نمی‌خورد)
```

## متغیرهای محیطی
| نام | کاربرد |
| --- | --- |
| `PORT` / `HOST` | درگاه و آدرس شنود (پیش‌فرض 3000) |
| `CHESSHUB_TOKEN_SECRET` | کلید امضای نشست؛ اگر نباشد، `server/data/secret.key` ساخته می‌شود |
| `TRUST_PROXY=1` | فقط پشت proxy مطمئن (روی Render خودکار است) تا IP واقعی از `x-forwarded-for` خوانده شود |

## ساختار
```
server.js            ورودی: مسیرها، هدرهای امنیتی، فایل‌های استاتیک
server/              auth، community (درس/مقاله)، rush، reviews، online-server (WebSocket)، sanitize، fs-safe
server/data/         داده‌های زنده (حساب‌ها، کلید، بازی‌ها) — در گیت/زیپ عمومی نگذار
public/              صفحات HTML، css، js، تصاویر، موتور Stockfish
tests/               node --test
```

## نکات امنیتی
- `server/data/` در `.gitignore` است؛ هرگز `secret.key` و `accounts.json` را منتشر نکن.
- محتوای کاربران (درس/مقاله) هنگام ذخیره و خواندن با `server/sanitize.js` پاک‌سازی می‌شود.
- بازی آنلاین هویت را از نشست حساب می‌گیرد؛ شناسهٔ خصوصی هرگز به دیگران فرستاده نمی‌شود.

## مجوزها
Stockfish و stockfish.js زیر GPLv3 هستند؛ جزئیات همهٔ مجوزها در صفحهٔ `/licenses`.
