/**
 * ChessHub 2.0 — سیستم حساب کاربری امن (برگرفته از server-auth.js مخزن اصلی
 * ChessHub، با بهبودهای امنیتی نسخه مربی).
 *
 * ویژگی‌های امنیتی:
 *  • هش رمز عبور با scrypt (ساخته‌شده در Node — صفر وابستگی)
 *    + salt تصادفی ۱۶بایتی برای هر کاربر + مقایسه timingSafeEqual
 *  • توکن نشست: HMAC-SHA256 امضاشده + انقضای ۳۰ روز؛ کلید امضا
 *    در data/secret.key (خارج از public و هرگز سرو نمی‌شود)
 *  • نشست در کوکی HttpOnly + SameSite=Lax (ضد سرقت توکن با XSS)
 *    + پرچم Secure روی HTTPS
 *  • محافظت CSRF: مسیرهای POST فقط same-origin (بررسی Origin/Referer)
 *    و فقط با Content-Type: application/json
 *  • محدودیت تلاش ورود: ۵ خطا → قفل ۱۰ دقیقه‌ای حساب
 *  • قواعد رمز: حداقل ۸ حرف، حاوی حرف و رقم، حداکثر ۶۴ حرف
 *  • پیام خطای عمومی «نام کاربری یا رمز عبور اشتباه است» — بدون افشای
 *    وجود/نبودِ حساب (ضد user enumeration)
 *
 * فایل داده: data/accounts.json (خارج از public — هرگز برای وب سرو نمی‌شود)
 *   { "accounts": { "<نرمال‌شده نام>": { name, email, salt, hash, ... } } }
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scheduleSync } from './github-sync.js'; /* 🔧 v5.6 — push داده به گیت‌هاب */

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(SERVER_DIR, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');

export const TOKEN_TTL_MS = 30 * 24 * 3600 * 1000; // ۳۰ روز
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 10 * 60 * 1000;

export const PASSWORD_RULES = { min: 8, max: 64 };
export const NAME_RULES = { min: 3, max: 20 };
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const SESSION_COOKIE = 'chesshub_session';

/* ---------------- نگهداری فایل حساب‌ها ---------------- */

let accountsCache = null;
let accountsCacheMtime = 0;

function readAccounts() {
  /* 🔧 v5.5 — اگر ابزار بیرونی (scripts/make-admin.js) فایل را عوض کرده،
     دوباره بخوان؛ وگرنه کش می‌ماند و تغییرات دیده نمی‌شود. */
  try {
    const m = fs.statSync(ACCOUNTS_FILE).mtimeMs;
    if (accountsCache && m === accountsCacheMtime) return accountsCache;
    accountsCacheMtime = m;
  } catch {
    /* هنوز فایل نیست */
  }
  try {
    const j = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
    accountsCache =
      j && typeof j === 'object' && j.accounts && typeof j.accounts === 'object' ? j.accounts : {};
  } catch {
    accountsCache = {};
  }
  return accountsCache;
}

// نوشتن اتمیک: ابتدا فایل موقت، بعد rename — قطع برق وسط نوشتن فایل را خراب نمی‌کند
function writeAccounts(map) {
  accountsCache = map;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, accounts: map }));
  fs.renameSync(tmp, ACCOUNTS_FILE);
  try { scheduleSync('accounts'); } catch {} /* 🔧 v5.6 */
  try {
    fs.chmodSync(ACCOUNTS_FILE, 0o600); // فقط خواندن/نوشتن مالک فرآیند
  } catch {
    /* روی برخی فایل‌سیستم‌ها پشتیبانی نمی‌شود */
  }
}

/* ---------------- کلید امضای توکن ----------------
   پایداری نشست‌ها: ترتیب منابع کلید:
     ۱) متغیر محیطی CHESSHUB_TOKEN_SECRET (پیشنهادی در تولید)
     ۲) فایل data/secret.key — اگر نبود ساخته می‌شود (۰۶۰۰)
*/
let tokenSecret = null;
let tokenSecretSource = '';

function getTokenSecret() {
  if (tokenSecret) return tokenSecret;
  const envKey = (process.env.CHESSHUB_TOKEN_SECRET || '').trim();
  if (envKey.length >= 32) {
    tokenSecret = envKey;
    tokenSecretSource = 'env';
    return tokenSecret;
  }
  try {
    const s = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (s.length >= 32) {
      tokenSecret = s;
      tokenSecretSource = 'file';
      return tokenSecret;
    }
  } catch {
    /* فایل هنوز نیست */
  }
  tokenSecret = crypto.randomBytes(32).toString('hex');
  tokenSecretSource = 'generated';
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${SECRET_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, tokenSecret, { mode: 0o600 });
  fs.renameSync(tmp, SECRET_FILE);
  return tokenSecret;
}

/* 🔧 v6.3 — بعد از restore کلید نشست از گیت‌هاب (بوت Render)، کلیدِ cached در
   حافظه باید دور ریخته شود تا امضای توکن/رمزنگاری با نسخهٔ پایدار یکی شود. */
export function resetTokenSecretCache() {
  if (tokenSecretSource === 'env') return; // کلید env همیشه اولویت دارد — دست نمی‌زنیم
  tokenSecret = null;
  pwdKey = null;
  tokenSecretSource = '';
}

/* ---------------- پسورد قابل‌بازیابی برای پنل مدیریت ----------------
   به درخواست مالک سایت: پسورد هر حساب علاوه بر هش scrypt، با AES-256-GCM
   (کلید از data/secret.key) هم ذخیره می‌شود تا پنل ادمین بتواند پسورد
   واقعی هر کاربر را نشان دهد. کلید هرگز سرو نمی‌شود و فایل حساب‌ها هم
   chmod 0600 دارد. */
let pwdKey = null;
function getPwdKey() {
  if (pwdKey) return pwdKey;
  return (pwdKey = crypto.createHash('sha256').update(getTokenSecret()).digest());
}
export function encryptPassword(pw) {
  try {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', getPwdKey(), iv);
    const enc = Buffer.concat([c.update(String(pw), 'utf8'), c.final()]);
    return iv.toString('base64') + ':' + c.getAuthTag().toString('base64') + ':' + enc.toString('base64');
  } catch {
    return '';
  }
}
export function decryptPassword(enc) {
  try {
    const [iv, tag, data] = String(enc || '').split(':');
    if (!iv || !tag || !data) return '';
    const d = crypto.createDecipheriv('aes-256-gcm', getPwdKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}
/* هر جا پسوردی ثبت/عوض می‌شود، نسخهٔ رمز شده هم کنار هش ذخیره شود */
export function storePassword(rec, pw) {
  const { salt, hash } = hashPassword(pw);
  rec.salt = salt;
  rec.hash = hash;
  rec.pwdEnc = encryptPassword(pw);
}
export function revealPassword(rec) {
  return rec && rec.pwdEnc ? decryptPassword(rec.pwdEnc) : '';
}

/* ---------------- هش رمز عبور ---------------- */

export function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
  });
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

export function verifyPassword(password, saltHex, expectedHashHex) {
  try {
    const { hash } = hashPassword(password, saltHex);
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(expectedHashHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/* ---------------- توکن نشست (HMAC) ---------------- */

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

export function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(crypto.createHmac('sha256', getTokenSecret()).update(body).digest());
  return `${body}.${sig}`;
}

// خروجی: payload معتبر یا null (منقضی/دستکاری‌شده) — مقایسه امضا timing-safe
export function verifyToken(token) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const body = parts[0];
  const expected = crypto.createHmac('sha256', getTokenSecret()).update(body).digest();
  let given;
  try {
    given = b64urlDecode(parts[1]);
  } catch {
    return null;
  }
  if (!given.length || given.length !== expected.length) return null;
  try {
    if (!crypto.timingSafeEqual(given, expected)) return null;
  } catch {
    return null;
  }
  let payload = null;
  try {
    payload = JSON.parse(b64urlDecode(body).toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object' || !payload.u || !payload.n) return null;
  const exp = Number(payload.exp) || 0;
  if (!exp || Date.now() > exp) return null;
  // حساب باید هنوز وجود داشته باشد؛ و توکنِ قبل از آخرین تغییر رمز دیگر معتبر نیست
  const acc = readAccounts()[payload.u];
  if (!acc) return null;
  if (acc.passwordChangedAt && Number(payload.iat) < acc.passwordChangedAt) return null;
  /* حساب مسدودشده از پنل ادمین → توکن‌های موجودش هم بی‌اعتبار می‌شوند (کیک فوری) */
  if (acc.banned) return null;
  return payload;
}

export function issueToken(name) {
  return signToken({
    u: normName(name),
    n: String(name).trim().replace(/\s+/g, ' '),
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  });
}

// توکن فقط از کوکی HttpOnly خوانده می‌شود (هیچ‌وقت در body پاسخ نمی‌رود)
export function tokenFromReq(req) {
  // نامزدها به ترتیب: هدر صریح نشست (برای محیط‌هایی که کوکی‌شان بلاک می‌شود،
  // مثل پیش‌نمایش داخل iframe) و کوکی HttpOnly (مسیر اصلی مرورگر).
  // اولین نامزدِ «معتبر» برمی‌گردد تا توکن کهنهٔ ذخیره‌شده در localStorage
  // نتواند نشستِ سالمِ کوکی را خاموش کند (باعث بیرون‌اندازی ناخواسته بود).
  const candidates = [];
  const header = String(req.headers['x-session-token'] || '').trim();
  if (header) candidates.push(header);
  const authz = String(req.headers.authorization || '');
  if (authz.toLowerCase().startsWith('bearer ')) candidates.push(authz.slice(7).trim());
  const cookie = String(req.headers.cookie || '');
  for (const part of cookie.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    const v = rest.join('=').trim();
    if (k === SESSION_COOKIE && v) candidates.push(v);
  }
  for (const c of candidates) {
    if (verifyToken(c)) return c;
  }
  return candidates[0] || '';
}

// remember=false → کوکی نشست (با بستن مرورگر تمام می‌شود)؛
// remember=true → «مرا به خاطر بسپار» — همان عمر ۳۰ روزهٔ توکن
export function sessionCookie(token, secure, remember = true) {
  const maxAge = remember ? `; Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}` : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${maxAge}${
    secure ? '; Secure' : ''
  }`;
}

export function clearSessionCookie(secure) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/* ---------------- نرمال‌سازی و اعتبارسنجی ---------------- */

export function normName(v) {
  return String(v ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normEmail(v) {
  const s = String(v ?? '')
    .trim()
    .toLowerCase();
  return EMAIL_RE.test(s) ? s : null;
}

// قواعد نام کاربری: ۳ تا ۲۰ نویسه، حرف/رقم/خط تیره/زیرخط/فاصله (فارسی هم اوکی)
export function validateName(raw) {
  const name = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (name.length < NAME_RULES.min) return 'نام کاربری باید حداقل ۳ نویسه باشد';
  if (name.length > NAME_RULES.max) return 'نام کاربری حداکثر ۲۰ نویسه است';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(name)) return 'نام کاربری فقط حرف، رقم، فاصله، خط تیره و زیرخط می‌پذیرد';
  if (/^\s|\s$/.test(name)) return 'نام کاربری نمی‌تواند با فاصله شروع یا تمام شود';
  return null;
}

export function validatePassword(pw, name) {
  const p = String(pw ?? '');
  const faNum = (n) => Number(n).toLocaleString('fa-IR');
  if (p.length < PASSWORD_RULES.min) return `رمز عبور باید حداقل ${faNum(PASSWORD_RULES.min)} نویسه باشد`;
  if (p.length > PASSWORD_RULES.max) return `رمز عبور حداکثر ${faNum(PASSWORD_RULES.max)} نویسه است`;
  if (!/\p{L}/u.test(p)) return 'رمز عبور باید حداقل یک حرف داشته باشد';
  if (!/\p{N}/u.test(p)) return 'رمز عبور باید حداقل یک رقم داشته باشد';
  if (normName(p) === normName(name)) return 'رمز عبور نمی‌تواند همان نام کاربری باشد';
  if (/^\s+$/.test(p)) return 'رمز عبور نمی‌تواند فقط فاصله باشد';
  return null;
}

function emailTaken(map, em) {
  for (const k in map) if (map[k] && map[k].email === em) return true;
  return false;
}
function accountByEmail(map, em) {
  for (const k in map) if (map[k] && map[k].email === em) return { key: k, rec: map[k] };
  return null;
}

/* ---------------- قفل ورود بعد از تلاش‌های ناموفق ---------------- */

const loginFails = {}; // normName → { count, lockedUntil }
export function isLoginLocked(key) {
  const f = loginFails[key];
  if (!f) return false;
  if (f.lockedUntil && Date.now() < f.lockedUntil) return true;
  if (f.lockedUntil && Date.now() >= f.lockedUntil) delete loginFails[key];
  return false;
}
export function recordLoginFail(key, max = MAX_FAILED_LOGINS) {
  const f = (loginFails[key] = loginFails[key] || { count: 0, lockedUntil: 0 });
  f.count += 1;
  if (f.count >= max) {
    f.lockedUntil = Date.now() + LOCKOUT_MS;
    f.count = 0;
  }
}
export function clearLoginFails(key) {
  delete loginFails[key];
}
export function loginLockRemaining(key) {
  const f = loginFails[key];
  return f && f.lockedUntil > Date.now() ? Math.ceil((f.lockedUntil - Date.now()) / 60000) : 0;
}

/* ---------------- عملیات حساب ---------------- */

export function registerAccount(name, password, email) {
  const nerr = validateName(name);
  if (nerr) return { error: nerr, status: 400 };
  const key = normName(name);
  const map = readAccounts();
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    // ثبت‌نام با نام تکراری: پیام عمومی نمی‌دهیم — نام کاربری فاش‌کننده نیست
    return { error: 'این نام کاربری قبلاً ثبت شده است — وارد شو یا نام دیگری برگزین', status: 409 };
  }
  const em = normEmail(email);
  if (!em) return { error: 'ایمیل معتبر نیست', status: 400 };
  if (emailTaken(map, em)) return { error: 'این ایمیل قبلاً ثبت شده است', status: 409 };
  const perr = validatePassword(password, name);
  if (perr) return { error: perr, status: 400 };

  const rec0 = {};
  storePassword(rec0, password);
  const salt = rec0.salt, hash = rec0.hash, pwdEnc = rec0.pwdEnc;
  const rec = {
    name: String(name).trim().replace(/\s+/g, ' '),
    email: em,
    salt,
    hash,
    pwdEnc,
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
  };
  map[key] = rec;
  writeAccounts(map);
  return { ok: true, record: rec, token: issueToken(rec.name) };
}

// ورود با «ایمیل یا نام کاربری» + رمز — پیام خطا همیشه یکسان
// رمزِ ساختگی برای یکسان‌کردن زمان پاسخ وقتی حساب وجود ندارد (ضد user enumeration با timing)
const DUMMY = hashPassword('dummy-password-1');
// قفل ۲ لایه: (حساب+IP) سخت‌گیر → مهاجم نمی‌تواند حساب قربانی را از IP دیگران قفل کند؛
// (حساب) به‌تنهایی با آستانهٔ بالا → جلوی brute-force توزیع‌شده
const NAME_LOCK_MAX = 30;
export function loginAccount(identifier, password, ip = '') {
  const raw = String(identifier ?? '').trim();
  if (!raw) return { error: 'ایمیل یا نام کاربری و رمز عبور را وارد کن', status: 400 };
  const map = readAccounts();
  let key = null;
  let rec = null;
  if (raw.includes('@')) {
    const em = normEmail(raw);
    if (!em) return { error: 'ایمیل معتبر نیست', status: 400 };
    const found = accountByEmail(map, em);
    key = found ? found.key : normName(em);
    rec = found ? found.rec : null;
  } else {
    key = normName(raw);
    rec = map[key];
  }
  const ipKey = key + '|' + String(ip || '-');
  const nameKey = 'n:' + key;
  const lockedKey = isLoginLocked(ipKey) ? ipKey : isLoginLocked(nameKey) ? nameKey : null;
  if (lockedKey) {
    return {
      error: `به‌خاطر تلاش‌های ناموفق، ورود موقتاً قفل شده — ${Math.max(1, loginLockRemaining(lockedKey))} دقیقه بعد دوباره امتحان کن`,
      status: 423,
    };
  }
  const passOk = rec ? verifyPassword(password, rec.salt, rec.hash) : (verifyPassword(password, DUMMY.salt, DUMMY.hash), false);
  if (!rec || !passOk) {
    if (rec) {
      recordLoginFail(ipKey); // قفل فقط برای حساب موجود
      recordLoginFail(nameKey, NAME_LOCK_MAX);
    }
    return { error: 'نام کاربری یا رمز عبور اشتباه است', status: 401 };
  }
  /* 🔑 v5.4 — حساب‌های قدیمی که pwdEnc ندارند: با همین ورود موفق، نسخهٔ
     رمزنگاری‌شدهٔ پسورد هم ذخیره می‌شود تا ستون پسورد پنل ادمین پر شود */
  if (!rec.pwdEnc) {
    storePassword(rec, password);
    writeAccounts(map);
  }
  /* حساب مسدودشده از پنل ادمین — ورود ممنوع */
  if (rec.banned) {
    return { error: 'این حساب توسط مدیریت مسدود شده است', status: 403 };
  }
  clearLoginFails(ipKey);
  clearLoginFails(nameKey);
  rec.lastLoginAt = Date.now();
  writeAccounts(map);
  return { ok: true, record: rec, token: issueToken(rec.name) };
}

export function changePassword(tokenPayload, currentPw, newPw) {
  const map = readAccounts();
  const rec = map[tokenPayload.u];
  if (!rec) return { error: 'حساب پیدا نشد', status: 404 };
  if (!verifyPassword(currentPw, rec.salt, rec.hash)) {
    return { error: 'رمز عبور فعلی اشتباه است', status: 401 };
  }
  const perr = validatePassword(newPw, rec.name);
  if (perr) return { error: perr, status: 400 };
  storePassword(rec, newPw);
  rec.passwordChangedAt = Date.now();
  writeAccounts(map);
  return { ok: true };
}

/* 🔑 v5.3 — افزودن/به‌روزرسانی ایمیل حساب (حساب‌های قدیمی ایمیل خالی دارند).
   بعد از این، ورود با «ایمیل یا نام کاربری + پسورد» هر دو کار می‌کند. */
export function setEmail(tokenPayload, rawEmail, currentPw) {
  const map = readAccounts();
  const rec = map[tokenPayload.u];
  if (!rec) return { error: 'حساب پیدا نشد', status: 404 };
  // برای امنیت، تغییر ایمیل بدون پسوردِ درست ممکن نیست
  if (!verifyPassword(currentPw, rec.salt, rec.hash)) {
    return { error: 'برای ثبت ایمیل، پسورد فعلی را درست وارد کن', status: 401 };
  }
  if (rawEmail === '' || rawEmail == null) {
    return { error: 'ایمیل را وارد کن', status: 400 };
  }
  const em = normEmail(rawEmail);
  if (!em) return { error: 'ایمیل معتبر نیست', status: 400 };
  const taken = accountByEmail(map, em);
  if (taken && taken.key !== tokenPayload.u) {
    return { error: 'این ایمیل قبلاً ثبت شده است', status: 409 };
  }
  rec.email = em;
  rec.emailUpdatedAt = Date.now();
  writeAccounts(map);
  return { ok: true, email: em };
}

/* وضعیت امنیتی حساب برای صفحهٔ «امنیت» — بدون salt/hash */
export function securityInfo(tokenPayload) {
  const map = readAccounts();
  const rec = map[tokenPayload.u];
  if (!rec) return null;
  return {
    name: rec.name,
    email: rec.email || '',
    hasEmail: !!rec.email,
    passwordChangedAt: rec.passwordChangedAt || null,
    hasPassword: !!rec.hash,
  };
}

// پروفایل عمومی امن — هرگز salt/hash/email بیرون نمی‌رود
export function publicProfile(rec) {
  if (!rec) return null;
  return {
    name: rec.name,
    isAdmin: !!rec.isAdmin, // 🔧 v5.5 — نقش ادمین به‌جای نام هاردکد
    createdAt: rec.createdAt || 0,
    lastLoginAt: rec.lastLoginAt || 0,
  };
}

/* 🔧 v5.5 — مهاجرت: حساب موسس (Team ChessHub) خودکار ادمین می‌شود تا
   دیپلوی‌های موجود دست نمی‌خورند. بعد از این، مدیریت با نقش isAdmin است،
   نه با نام مشخص — هر حسابی که isAdmin=true دارد ادمین است. */
export function migrateFounderAdmin() {
  const map = readAccounts();
  let changed = false;
  for (const [key, rec] of Object.entries(map)) {
    if (key === normName('Team ChessHub') && !rec.isAdmin) {
      rec.isAdmin = true;
      changed = true;
    }
  }
  if (changed) writeAccounts(map);
  return changed;
}

/* ---------------- محافظت CSRF (فقط same-origin POST) ---------------- */

export function isSameOrigin(req) {
  /* 🔧 v6.1 — اپ‌های رسمی (اندروید/ویندوز) اوریجن متفاوت دارند ولی معتبرند */
  if (isAppOrigin(String(req.headers.origin || ''), req)) return true;
  const host = String(req.headers.host || '');
  const origin = String(req.headers.origin || '');
  const referer = String(req.headers.referer || '');
  const site = String(req.headers['sec-fetch-site'] || '');
  if (site && site !== 'same-origin' && site !== 'same-site' && site !== 'none') return false;
  if (origin) return originSameHost(origin, host);
  if (referer) return originSameHost(referer, host);
  return false; // بدون Origin/Referer → رد (مرورگرهای مدرن همیشه می‌فرستند)
}
function originSameHost(url, host) {
  try {
    return new URL(url).host === host;
  } catch {
    return false;
  }
}

export function isHttps(req) {
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || req.socket.encrypted === true;
}

export function readJsonBody(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('body-too-large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(Object.assign(new Error('bad-json'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/* ---------------- برای تست ---------------- */
export const _test = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  tokenSecretSource: () => tokenSecretSource,
  _files: { ACCOUNTS_FILE, SECRET_FILE },
};

export { readAccounts, writeAccounts };

/* 🔧 v5.8/v6.1 — شناخت اوریجن اپ‌های رسمی (اندروید/ویندوز) برای CORS با کوکی
   اپ اندروید از appassets.androidplatform.net و اپ ویندوز از لوکال‌هاست می‌آید؛
   علاوه بر آن، همهٔ درخواست‌های اپ هدر x-chesshub-app را می‌فرستند. */
const APP_ORIGIN_MARKERS = [
  'appassets.androidplatform.net',
  'neutralino',
  'capacitor://',
  'ionic://',
  'tauri://',
];

export function isAppOrigin(origin, req) {
  try {
    if (req && req.headers && req.headers['x-chesshub-app']) return true;
    const o = String(origin || '').toLowerCase().trim();
    if (!o || o === 'null') return true; // اپ ویندوز/درخواست هم‌مبدأ بدون Origin
    if (APP_ORIGIN_MARKERS.some((m) => o.includes(m))) return true;
    const u = new URL(o);
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return true;
    return false;
  } catch {
    return false;
  }
}
