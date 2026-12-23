/**
 * ChessHub — static.js
 * ------------------------------------------------------------
 * سرو فایل‌های استاتیک سریع و امن:
 *  • فشرده‌سازی Brotli/gzip برای فایل‌های متنی و wasm (نتیجه در حافظه کش می‌شود؛ با تغییر فایل خودکار نو می‌شود)
 *  • ETag + پاسخ 304 (بازدید دوم تقریباً بدون انتقال داده)
 *  • Cache-Control متناسب با نوع فایل
 * بدون وابستگی؛ فقط node:zlib.
 */
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { brotliCompress, gzip, constants as zc } from 'node:zlib';
import { promisify } from 'node:util';

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

// فشرده‌شدنی‌ها (تصاویر png/jpg/webp و فونت woff/woff2 از قبل فشرده‌اند)
const COMPRESSIBLE = new Set([
  '.html', '.css', '.js', '.json', '.svg', '.xml', '.txt', '.wasm', '.pgn', '.webmanifest', '.ttf', '.otf', '.md',
]);
const MIN_COMPRESS = 1024; // زیر ۱KB ارزش ندارد
const MAX_MEM_RAW = 512 * 1024; // نسخهٔ خام فقط برای فایل‌های کوچک در حافظه می‌ماند

function cacheControl(ext) {
  if (ext === '.html') return 'no-cache'; // همیشه با ETag بازبینی می‌شود
  if (['.woff2', '.woff', '.ttf', '.otf', '.wasm'].includes(ext)) return 'public, max-age=2592000'; // ۳۰ روز
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico'].includes(ext)) return 'public, max-age=604800'; // ۷ روز
  return 'public, max-age=3600, must-revalidate'; // js/css/json: ساعتی + ETag
}

const cache = new Map(); // absPath → { sig, raw?, br?, gzip?, pending }

function pickEncoding(req) {
  const ae = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/.test(ae)) return 'br';
  if (/\bgzip\b/.test(ae)) return 'gzip';
  return null;
}

async function variant(entry, absPath, enc, size) {
  if (entry[enc]) return entry[enc];
  const key = 'p_' + enc;
  if (!entry[key]) {
    entry[key] = (async () => {
      const raw = entry.raw || (await readFile(absPath));
      const out = enc === 'br'
        ? await brotli(raw, { params: { [zc.BROTLI_PARAM_QUALITY]: size > 1_000_000 ? 5 : 8, [zc.BROTLI_PARAM_SIZE_HINT]: raw.length } })
        : await gz(raw, { level: 6 });
      entry[enc] = out;
      return out;
    })().finally(() => { entry[key] = null; });
  }
  return entry[key];
}

/**
 * @returns {Promise<boolean>} true اگر پاسخ داده شد؛ false اگر فایل قابل‌سرو نبود (۴۰۴)
 */
export async function serveFile(req, res, absPath, { mime, headers = {}, maxSize = 100 * 1024 * 1024 }) {
  const ext = extname(absPath).toLowerCase();
  const type = mime[ext];
  if (!type) return false;
  let info;
  try { info = await stat(absPath); } catch { return false; }
  if (!info.isFile() || info.size > maxSize) return false;

  const sig = `${info.size}-${Math.floor(info.mtimeMs)}`;
  let entry = cache.get(absPath);
  if (!entry || entry.sig !== sig) {
    entry = { sig };
    if (info.size <= MAX_MEM_RAW) entry.raw = await readFile(absPath);
    cache.set(absPath, entry);
    if (cache.size > 600) cache.delete(cache.keys().next().value); // سقف تعداد
  }

  const compressible = COMPRESSIBLE.has(ext) && info.size >= MIN_COMPRESS;
  const enc = compressible ? pickEncoding(req) : null;
  const etag = `W/"${sig}${enc ? '-' + enc : ''}"`;
  const base = {
    'content-type': type,
    'x-content-type-options': 'nosniff',
    'cache-control': cacheControl(ext),
    etag,
    ...headers,
  };
  if (compressible) base.vary = 'Accept-Encoding';

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, base);
    res.end();
    return true;
  }
  let body;
  if (enc) {
    body = await variant(entry, absPath, enc, info.size);
    base['content-encoding'] = enc;
  } else {
    body = entry.raw || (await readFile(absPath));
  }
  base['content-length'] = body.length;
  res.writeHead(200, base);
  res.end(body); // برای HEAD، Node خودش بدنه را نمی‌فرستد
  return true;
}
