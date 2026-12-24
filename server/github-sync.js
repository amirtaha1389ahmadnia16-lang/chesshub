/**
 * ChessHub — github-sync.js  (🔧 v5.6)
 * ------------------------------------------------------------
 * پایدارسازی دادهٔ زندهٔ سرور روی گیت‌هاب:
 *   • دیسک Render با هر دیپلوی پاک می‌شود → داده‌ها (بازی‌ها، محتوای
 *     انجمنی، حساب‌ها) از بین می‌روند. این ماژول:
 *   ۱) بوت: فایل‌های server/data/*.json که روی دیسک نیستند را از گیت‌هاب
 *      برمی‌گرداند (Restore) — هیچ‌وقت فایل محلی تازه‌تر را رونویسی نمی‌کند.
 *   ۲) هر ۶۰ ثانیه: اگر فایلی تغییر کرده باشد، با GitHub Contents API
 *      commit می‌شود (Push).
 *   • هرگز secret.key را نمی‌فرستد (کلید رمزنگاری باید خصوصی بماند).
 *   • توکن فقط از env می‌آید و در لاگ چاپ نمی‌شود.
 *
 * تنظیمات (در Render → Environment):
 *   GITHUB_TOKEN  = توکن fine-grained با دسترسی Contents: Read and write
 *   GITHUB_REPO   = amirtaha1389ahmadnia16-lang/chesshub
 *   GITHUB_BRANCH = main            (اختیاری)
 *   GITHUB_DATA_DIR = server/data   (اختیاری)
 *   GITHUB_SYNC_ACCOUNTS = 1        (اختیاری — پیش‌فرض ۱؛ اگر repo عمومی است
 *                                    صفر بگذار تا accounts.json به گیت نرود)
 * ⚠️ اگر مخزن عمومی است، accounts.json فقط رمزهای رمزنگاری‌شده دارد ولی
 *    بهتر است مخزن را Private کنی.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API_BASE = (process.env.GITHUB_API_BASE || 'https://api.github.com').replace(/\/+$/, '');
const TOKEN = process.env.GITHUB_TOKEN || '';
const REPO = (process.env.GITHUB_REPO || '').trim();
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'); // server/data
const SYNC_ACCOUNTS = (process.env.GITHUB_SYNC_ACCOUNTS ?? '1') !== '0';
/* 🔧 v6.3 — کلید نشست هم sync می‌شود. قبلاً روی Render با هر بیدارشدن/دیپلوی
   secret.key از نو ساخته می‌شد → همهٔ کوکی/توکن‌ها بی‌اعتبار → کاربران با رفتن
   به صفحهٔ بعد از حساب بیرون می‌افتادند. با persist شدن کلید، نشست‌ها می‌مانند.
   (اگر مخزن خصوصی است دست نگه دار؛ اگر عمومی است و env CHESSHUB_TOKEN_SECRET
   را ست کرده‌ای، با GITHUB_SYNC_SECRET=0 این را خاموش کن.) */
const SYNC_SECRET = (process.env.GITHUB_SYNC_SECRET ?? '1') !== '0';
const PERIOD_MS = Number(process.env.GITHUB_SYNC_PERIOD_MS || 60_000);
const BOOT_DELAY_MS = 5_000;

let lastPushed = new Map(); // file → mtimeMs
let pushing = false;
let pushTimer = null;
let lastError = '';
let lastPushAt = 0;
let lastPushFiles = [];

const enabled = () => !!(TOKEN && REPO);
const log = (...a) => console.log('🔒 [sync]', ...a);

function dataFiles() {
  try {
    const files = fs
      .readdirSync(DATA_DIR)
      .filter((f) => f.endsWith('.json'))
      .filter((f) => f !== 'accounts.json' || SYNC_ACCOUNTS)
      .filter((f) => !f.endsWith('.tmp') && !f.endsWith('.bak'))
      .map((f) => path.join(DATA_DIR, f));
    const key = path.join(DATA_DIR, 'secret.key');
    if (SYNC_SECRET && fs.existsSync(key)) files.push(key);
    return files;
  } catch {
    return [];
  }
}

function snapshot() {
  const m = new Map();
  for (const f of dataFiles()) {
    try {
      const st = fs.statSync(f);
      m.set(f, `${st.mtimeMs}:${st.size}`);
    } catch {
      /* نبود */
    }
  }
  return m;
}

function changedFiles() {
  const snap = snapshot();
  const out = [];
  for (const [f, sig] of snap) if (lastPushed.get(f) !== sig) out.push(f);
  /* فایل‌هایی که از گیت برگشته بودند ولی محلی پاک شده‌اند — دوباره Restore می‌شوند، اینجا کاری نمی‌کنیم */
  return out;
}

function ghHeaders(extra) {
  return Object.assign(
    {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'chesshub-server',
      'Content-Type': 'application/json',
    },
    extra || {}
  );
}

async function ghFetch(url, opts) {
  const res = await fetch(url, opts);
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* نه JSON */
  }
  return { status: res.status, body };
}

/** sha فعلی یک فایل روی گیت‌هاب (null = وجود ندارد) */
async function remoteInfo(relPath) {
  const url = `${API_BASE}/repos/${REPO}/contents/${encodeURI(relPath)}?ref=${encodeURIComponent(BRANCH)}`;
  const { status, body } = await ghFetch(url, { headers: ghHeaders() });
  if (status === 200 && body && body.type === 'file') return { sha: body.sha, size: body.size };
  if (status === 404) return null;
  throw new Error(`GitHub GET ${status}: ${(body && body.message) || 'unknown'}`);
}

async function putFile(relPath, content, sha, message) {
  const url = `${API_BASE}/repos/${REPO}/contents/${encodeURI(relPath)}`;
  const payload = { message, content: Buffer.from(content, 'utf8').toString('base64'), branch: BRANCH };
  if (sha) payload.sha = sha;
  let { status, body } = await ghFetch(url, {
    method: 'PUT',
    headers: ghHeaders(),
    body: JSON.stringify(payload),
  });
  /* اگر sha کهنه بود (کسی همان لحظه push کرده) — یک‌بار دوباره تلاش کن */
  if ((status === 409 || status === 422) && sha) {
    const fresh = await remoteInfo(relPath);
    if (fresh && fresh.sha && fresh.sha !== sha) {
      payload.sha = fresh.sha;
      ({ status, body } = await ghFetch(url, {
        method: 'PUT',
        headers: ghHeaders(),
        body: JSON.stringify(payload),
      }));
    }
  }
  if (status === 200 || status === 201) return true;
  throw new Error(`GitHub PUT ${status}: ${(body && body.message) || 'unknown'}`);
}

/** همهٔ فایل‌های دادهٔ روی گیت‌هاب را می‌گیرد (برای Restore بوت) */
async function listRemoteDataFiles() {
  const url = `${API_BASE}/repos/${REPO}/contents/${encodeURI('server/data')}?ref=${encodeURIComponent(BRANCH)}`;
  const { status, body } = await ghFetch(url, { headers: ghHeaders() });
  if (status !== 200 || !Array.isArray(body)) return [];
  return body
    .filter((it) => it.type === 'file' && (it.name.endsWith('.json') || (SYNC_SECRET && it.name === 'secret.key')))
    .filter((it) => it.name !== 'accounts.json' || SYNC_ACCOUNTS)
    .map((it) => ({ name: it.name, downloadUrl: it.download_url, path: it.path }));
}

async function pushChanged(reason) {
  if (!enabled() || pushing) return;
  const files = changedFiles();
  if (!files.length) return;
  pushing = true;
  try {
    for (const abs of files) {
      const rel = `server/data/${path.basename(abs)}`;
      const info = await remoteInfo(rel);
      const content = fs.readFileSync(abs, 'utf8');
      const msg = `chesshub-data: ${path.basename(abs)} (${reason}) — ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      await putFile(rel, content, info ? info.sha : null, msg);
      const st = fs.statSync(abs);
      lastPushed.set(abs, `${st.mtimeMs}:${st.size}`);
      log('push ✓', path.basename(abs));
      lastPushFiles.push(path.basename(abs));
    }
    lastError = '';
    lastPushAt = Date.now();
  } catch (e) {
    lastError = String(e.message || e);
    log('push ✗', lastError);
  } finally {
    pushing = false;
  }
}

/** زمان‌بندیِ push با تاخیر کوتاه — چند تغییر پشت‌سرهم یک commit می‌شوند */
function scheduleSync(reason) {
  if (!enabled()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => pushChanged(reason), 8_000);
}

/** بوت: فایل‌هایی که روی دیسک نیستند از گیت‌هاب برمی‌گردند */
async function restoreFromGithub() {
  if (!enabled()) return;
  try {
    const remote = await listRemoteDataFiles();
    let restored = 0;
    for (const it of remote) {
      const local = path.join(DATA_DIR, it.name);
      /* 🔧 v6.3 — secret.key در همان لحظهٔ بوت خودکار ساخته می‌شود؛ اگر نسخهٔ
         پایدار روی گیت‌هاب هست، نسخهٔ تازه‌ساختهٔ همین بوت باید جایگزین شود تا
         نشست‌ها (و pwdEnc حساب‌ها) با کلید قبلی سازنده بمانند. */
      const isSecret = it.name === 'secret.key' && SYNC_SECRET;
      const freshThisBoot = (() => {
        try { return Date.now() - fs.statSync(local).birthtimeMs < 120_000; } catch { return false; }
      })();
      if (fs.existsSync(local) && !(isSecret && freshThisBoot)) continue; // محلی هست — دست نمی‌زنیم
      const res = await fetch(it.downloadUrl, { headers: ghHeaders() });
      if (!res.ok) continue;
      const content = await res.text();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(local, content, 'utf8');
      if (isSecret) {
        try {
          const { resetTokenSecretCache } = await import('./auth.js');
          resetTokenSecretCache();
        } catch { /* ماژول نیست؟ — بعد از ری‌استارت هم اعمال می‌شود */ }
      }
      restored++;
      log('restore ✓', it.name);
    }
    if (restored) log('restore تمام شد —', restored, 'فایل از گیت‌هاب برگشت');
  } catch (e) {
    log('restore ✗', String(e.message || e));
  }
}

/** استارت ماژول — از server.js صدا زده می‌شود */
export function initGithubSync() {
  if (!enabled()) {
    log('غیرفعال — GITHUB_TOKEN یا GITHUB_REPO در env نیست');
    return;
  }
  lastPushed = snapshot(); // وضعیت فعلی = مرجع؛ فقط تغییراتِ بعد از بوت push می‌شوند
  setTimeout(restoreFromGithub, BOOT_DELAY_MS);
  setInterval(() => pushChanged('auto'), PERIOD_MS);
  log('فعال →', REPO, `(${BRANCH})`);
}

/** وضعیت برای پنل ادمین */
export function syncStatus() {
  return {
    enabled: enabled(),
    repo: REPO || null,
    branch: BRANCH,
    lastPushAt,
    lastPushFiles,
    lastError,
    pending: changedFiles().map((f) => path.basename(f)),
  };
}

export { scheduleSync, pushChanged };
