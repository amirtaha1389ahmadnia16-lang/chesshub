/**
 * ChessHub — sanitize.js
 * ------------------------------------------------------------
 * پاک‌سازی HTML محتوای کاربران (درس/مقاله) — بدون وابستگی.
 * روش: توکنایزر + allowlist (نه regex-حذف). هر چیزی که در فهرست مجاز نباشد
 * حذف می‌شود؛ تگ‌های خطرناک (script/style/iframe/…) با محتوایشان حذف می‌شوند؛
 * خروجی همیشه متوازن (تگ‌های باز بسته می‌شوند) و همه مقادیر attribute دوباره escape می‌شوند.
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup', 'small', 'mark',
  'code', 'pre', 'blockquote', 'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  'a', 'img', 'figure', 'figcaption',
]);
const VOID_TAGS = new Set(['br', 'hr', 'img']);
// این تگ‌ها همراه با «محتوای داخلشان» حذف می‌شوند
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noscript',
  'template', 'svg', 'math', 'textarea', 'select', 'option', 'title', 'head', 'xmp', 'plaintext',
  'noembed', 'noframes', 'audio', 'video', 'canvas', 'form', 'button', 'input',
]);

const ALLOWED_STYLE_PROPS = new Set([
  'color', 'background-color', 'background', 'text-align', 'direction', 'unicode-bidi',
  'font-size', 'font-weight', 'font-style', 'font-family', 'text-decoration', 'line-height',
  'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
  'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'width', 'max-width', 'border', 'border-radius', 'list-style-type', 'letter-spacing',
]);

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n', lpar: '(', rpar: ')', sol: '/', bsol: '\\' };

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (m, g) => {
    if (g[0] === '#') {
      const code = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    const v = NAMED_ENTITIES[g.toLowerCase()];
    return v === undefined ? m : v;
  });
}

function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escText(s) {
  /* 🔒 v2.1 — «&» هم escape می‌شود؛ بدون این، ورودی مثل «&ltimg onerror=…&gt»
     در مرورگر به‌صورت legacy-entity بدون سمی‌کالن دوباره به تگ واقعی
     بازسازی می‌شد → XSS ذخیره‌شده.
     🔧 v2.2 — اما entityهای درستِ همین خروجی (که از pass قبلی مانده‌اند)
     دوباره escape نمی‌شوند تا پاک‌ساز idempotent بماند (publicItem محتوای
     ذخیره‌شده را مجدداً sanitize می‌کند؛ قبلاً هر بار «&amp;amp;» می‌ساخت).
     نکته: فقط entity «با سمی‌کالن» مستثناست — «&ltimg» بدون سمی‌کالن
     همچنان escape می‌شود و خنثی می‌ماند. */
  return String(s)
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** URL امن یا null. kind: 'link' | 'img' */
export function safeUrl(raw, kind) {
  const decoded = decodeEntities(raw);
  // حذف کاراکترهای کنترلی/فاصله‌ای که مرورگر هنگام تشخیص scheme نادیده می‌گیرد
  const compact = decoded.replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/g, '');
  if (!compact || compact.length > 2000) return null;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact);
  if (m) {
    const scheme = m[1].toLowerCase();
    if (scheme === 'http' || scheme === 'https') return decoded.trim();
    if (kind === 'link' && scheme === 'mailto') return decoded.trim();
    if (kind === 'img' && scheme === 'data' && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(compact)) return compact;
    return null;
  }
  // نسبی: باید با / یا # یا نام فایل شروع شود (backslash مجاز نیست)
  if (compact.includes('\\')) return null;
  return decoded.trim();
}

function cleanStyle(raw) {
  const decoded = decodeEntities(raw).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const decl of decoded.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim();
    if (!ALLOWED_STYLE_PROPS.has(prop)) continue;
    if (!val || val.length > 120) continue;
    if (/url\s*\(|expression|javascript|@import|behavior|binding|[<>\\{}]/i.test(val)) continue;
    out.push(prop + ': ' + val);
  }
  return out.join('; ');
}

const ATTR_RE = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function buildAttrs(tag, attrSrc) {
  const out = [];
  let hasHref = false;
  let m;
  ATTR_RE.lastIndex = 0;
  const seen = new Set();
  while ((m = ATTR_RE.exec(attrSrc))) {
    const name = m[1].toLowerCase();
    if (seen.has(name)) continue;
    seen.add(name);
    const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    if (name.startsWith('on')) continue; // همهٔ event handlerها
    switch (name) {
      case 'class':
        if (/^[\w\s-]{0,120}$/.test(val)) out.push(`class="${escAttr(val)}"`);
        break;
      case 'dir':
        if (/^(rtl|ltr|auto)$/i.test(val)) out.push(`dir="${val.toLowerCase()}"`);
        break;
      case 'lang':
        if (/^[a-zA-Z-]{2,10}$/.test(val)) out.push(`lang="${val}"`);
        break;
      case 'title':
        out.push(`title="${escAttr(decodeEntities(val).slice(0, 200))}"`);
        break;
      case 'style': {
        const s = cleanStyle(val);
        if (s) out.push(`style="${escAttr(s)}"`);
        break;
      }
      case 'href':
        if (tag === 'a') {
          const u = safeUrl(val, 'link');
          if (u) { out.push(`href="${escAttr(u)}"`); hasHref = true; }
        }
        break;
      case 'src':
        if (tag === 'img') {
          const u = safeUrl(val, 'img');
          if (u) out.push(`src="${escAttr(u)}"`);
        }
        break;
      case 'alt':
        if (tag === 'img') out.push(`alt="${escAttr(decodeEntities(val).slice(0, 300))}"`);
        break;
      case 'width':
      case 'height':
        if (tag === 'img' && /^\d{1,4}$/.test(val)) out.push(`${name}="${val}"`);
        break;
      case 'colspan':
      case 'rowspan':
        if ((tag === 'td' || tag === 'th') && /^\d{1,2}$/.test(val)) out.push(`${name}="${val}"`);
        break;
      case 'start':
        if (tag === 'ol' && /^\d{1,4}$/.test(val)) out.push(`start="${val}"`);
        break;
      case 'class':
        /* 🔧 v6.1 — کلاس برای بلوک تختهٔ آموزشی (ch-page و…) — مقدار محدود و امن */
        if (/^[a-zA-Z0-9 _\-]{1,200}$/.test(val)) out.push(`class="${escAttr(val)}"`);
        break;
      case 'data-cfg':
        /* 🔧 v6.1 — پیکربندی بلوک تختهٔ آموزشی: JSON؛ ورودی مرورگر یک‌بار اسکیپ
           شده است → اول دیکد، بعد اعتبارسنجی، بعد escAttr یک‌مرتبه‌ای */
        try {
          const dv = decodeEntities(val);
          if (/^[^<>`]{1,8000}$/.test(dv)) out.push(`data-cfg="${escAttr(dv)}"`);
        } catch (e3) { /* بی‌مقدار رد شود */ }
        break;
      default:
        break; // هر attribute دیگر (id, name, …) حذف می‌شود
    }
  }
  if (tag === 'a' && hasHref) out.push('target="_blank"', 'rel="noopener noreferrer nofollow ugc"');
  if (tag === 'img') out.push('loading="lazy"', 'referrerpolicy="no-referrer"');
  return out.length ? ' ' + out.join(' ') : '';
}

const TAG_RE = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/;

export function sanitizeHtml(input, { maxLen = 200_000 } = {}) {
  const src = String(input == null ? '' : input).slice(0, maxLen);
  let out = '';
  const stack = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt === -1) { out += escText(src.slice(i)); break; }
    if (lt > i) out += escText(src.slice(i, lt));
    // کامنت / doctype / CDATA / processing instruction → حذف
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (src[lt + 1] === '!' || src[lt + 1] === '?') {
      const end = src.indexOf('>', lt + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    const m = TAG_RE.exec(src.slice(lt, lt + 4000));
    if (!m) { out += '&lt;'; i = lt + 1; continue; }
    i = lt + m[0].length;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (!closing && DROP_WITH_CONTENT.has(tag)) {
      const re = new RegExp('</' + tag + '\\s*>', 'i');
      const rest = src.slice(i);
      const cm = re.exec(rest);
      i = cm ? i + cm.index + cm[0].length : n;
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) continue; // تگ ناشناخته: فقط خودِ تگ حذف می‌شود، متن داخلش می‌ماند
    if (closing) {
      const idx = stack.lastIndexOf(tag);
      if (idx === -1) continue;
      while (stack.length > idx) out += `</${stack.pop()}>`;
      continue;
    }
    out += `<${tag}${buildAttrs(tag, m[3] || '')}>`;
    if (!VOID_TAGS.has(tag)) {
      stack.push(tag);
      if (stack.length > 200) { // عمق بیش‌ازحد → جلوگیری از DOM bomb
        while (stack.length) out += `</${stack.pop()}>`;
        break;
      }
    }
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

/** متن ساده: همهٔ تگ‌ها حذف می‌شوند */
export function stripTags(input, maxLen = 500) {
  return sanitizeHtml(input, { maxLen }).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').slice(0, maxLen);
}
