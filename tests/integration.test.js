/**
 * تست یکپارچه: سرور واقعی روی یک کپی موقت (دادهٔ واقعی پروژه دست نمی‌خورد).
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, cpSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import crypto from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3200 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const HOST = `127.0.0.1:${PORT}`;
let tmp, child;

before(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'chesshub-test-'));
  cpSync(join(ROOT, 'server.js'), join(tmp, 'server.js'));
  cpSync(join(ROOT, 'package.json'), join(tmp, 'package.json'));
  cpSync(join(ROOT, 'server'), join(tmp, 'server'), { recursive: true, filter: (p) => !/server[\\/]data/.test(p) });
  mkdirSync(join(tmp, 'server', 'data'), { recursive: true });
  mkdirSync(join(tmp, 'public', 'data'), { recursive: true });
  writeFileSync(join(tmp, 'public', 'index.html'), '<!doctype html><title>t</title>');
  mkdirSync(join(tmp, 'public', 'css'), { recursive: true });
  writeFileSync(join(tmp, 'public', 'css', 'big.css'), 'body{color:#123456;margin:0;padding:0}\n'.repeat(400));
  writeFileSync(join(tmp, 'public', 'css', 'tiny.css'), 'a{b:c}');
  writeFileSync(join(tmp, 'public', 'data', 'x.json.bak'), '{}');
  writeFileSync(join(tmp, 'public', '.secret'), 'x');
  child = spawn(process.execPath, ['server.js'], { cwd: tmp, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + '/api/v1/health'); if (r.ok) return; } catch { /* هنوز بالا نیامده */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(async () => {
  if (child) await new Promise((r) => { child.once('exit', r); child.kill('SIGKILL'); });
  rmSync(tmp, { recursive: true, force: true });
});

const J = { 'content-type': 'application/json', origin: BASE };
async function post(path, body, headers = {}) {
  return fetch(BASE + path, { method: 'POST', headers: { ...J, ...headers }, body: JSON.stringify(body) });
}
function cookieOf(r) { return (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).filter((c) => c.startsWith('chesshub_session=')).join('; '); }
async function register(name) {
  const r = await post('/api/v1/auth/register', { name, password: 'pass1234x', email: name.toLowerCase() + '@test.io' });
  assert.equal(r.status, 201);
  return cookieOf(r);
}

/* ---- کلاینت WebSocket خام (بدون وابستگی) ---- */
function wsConnect({ origin = BASE, cookie = '' } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PORT, '127.0.0.1');
    const key = crypto.randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0), upgraded = false, status = '';
    const msgs = [];
    const waiters = [];
    sock.on('connect', () => sock.write(`GET / HTTP/1.1\r\nHost: ${HOST}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${origin ? 'Origin: ' + origin + '\r\n' : ''}${cookie ? 'Cookie: ' + cookie + '\r\n' : ''}\r\n`));
    const api = {
      raw: [],
      send(o) {
        const p = Buffer.from(JSON.stringify(o)); const mask = crypto.randomBytes(4);
        const hdr = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : Buffer.from([0x81, 0x80 | 126, p.length >> 8, p.length & 255]);
        const m = Buffer.from(p.map((b, i) => b ^ mask[i % 4]));
        sock.write(Buffer.concat([hdr, mask, m]));
      },
      next(type, ms = 3000) {
        return new Promise((res, rej) => {
          const hit = msgs.findIndex((m) => m.t === type);
          if (hit >= 0) return res(msgs.splice(hit, 1)[0]);
          const t = setTimeout(() => rej(new Error('timeout waiting ' + type)), ms);
          waiters.push({ type, res: (m) => { clearTimeout(t); res(m); } });
        });
      },
      close() { sock.destroy(); },
    };
    sock.on('data', (c) => {
      buf = Buffer.concat([buf, c]);
      if (!upgraded) {
        const i = buf.indexOf('\r\n\r\n'); if (i < 0) return;
        status = buf.slice(0, buf.indexOf('\r\n')).toString();
        buf = buf.slice(i + 4);
        if (!status.includes('101')) { sock.destroy(); return resolve({ rejected: status, close() {} }); }
        upgraded = true; resolve(api);
      }
      while (buf.length >= 2) {
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const text = buf.slice(off, off + len).toString('utf8'); buf = buf.slice(off + len);
        api.raw.push(text);
        let m; try { m = JSON.parse(text); } catch { continue; }
        const w = waiters.findIndex((x) => x.type === m.t);
        if (w >= 0) waiters.splice(w, 1)[0].res(m); else msgs.push(m);
      }
    });
    sock.on('error', reject);
  });
}

test('هدرهای امنیتی روی همهٔ پاسخ‌ها', async () => {
  const r = await fetch(BASE + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.match(r.headers.get('content-security-policy'), /object-src 'none'/);
  assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const api = await fetch(BASE + '/api/v1/health');
  assert.ok(api.headers.get('content-security-policy'));
});

test('HEAD کار می‌کند', async () => {
  assert.equal((await fetch(BASE + '/', { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(BASE + '/api/v1/health', { method: 'HEAD' })).status, 200);
});

test('.bak و dotfile و traversal سرو نمی‌شوند', async () => {
  for (const p of ['/data/x.json.bak', '/.secret', '/server/data/accounts.json', '/%2e%2e/server.js', '/..%2fserver.js']) {
    assert.equal((await fetch(BASE + p)).status, 404, p);
  }
});

test('XSS ذخیره‌شده در درس پاک‌سازی می‌شود (نوشتن و خواندن)', async () => {
  const cookie = await register('Xss1');
  const evil = '<h3>t</h3><script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">l</a><p style="position:fixed">ok</p>';
  const r = await post('/api/community/publish', { type: 'lessons', action: 'publish', item: { title: 'T', content: evil, visibility: 'public' } }, { cookie });
  assert.equal(r.status, 201);
  const j = await (await fetch(BASE + '/api/community/content')).json();
  const c = j.lessons[0].content;
  assert.ok(!/<script|onerror|javascript:|position/.test(c), c);
  assert.match(c, /<h3>t<\/h3>/);
});

test('مقالات خصوصی برای دیگران برنمی‌گردد', async () => {
  const cookie = await register('Writer1');
  await post('/api/community/publish', { type: 'articles', action: 'publish', item: { title: 'Secret', content: 'x', visibility: 'private' } }, { cookie });
  const anon = await (await fetch(BASE + '/api/community/content')).json();
  assert.ok(!anon.articles.some((a) => a.title === 'Secret'));
  const own = await (await fetch(BASE + '/api/community/content', { headers: { cookie } })).json();
  assert.ok(own.articles.some((a) => a.title === 'Secret'));
});

test('رکورد Rush غیرمنطقی رد می‌شود', async () => {
  const cookie = await register('Rusher1');
  assert.equal((await post('/api/rush/records', { mode: '3min', score: 999999 }, { cookie })).status, 400);
  assert.equal((await post('/api/rush/records', { mode: '3min', score: 30 }, { cookie })).status, 200);
});

test('تغییر رمز، توکن قبلی را باطل می‌کند', async () => {
  const old = await register('Pwchg1');
  assert.equal((await fetch(BASE + '/api/v1/auth/me', { headers: { cookie: old } })).status, 200);
  await new Promise((r) => setTimeout(r, 15));
  const r = await post('/api/v1/auth/change-password', { currentPassword: 'pass1234x', newPassword: 'newpass5678' }, { cookie: old });
  assert.equal(r.status, 200);
  assert.equal((await fetch(BASE + '/api/v1/auth/me', { headers: { cookie: old } })).status, 401);
  assert.equal((await fetch(BASE + '/api/v1/auth/me', { headers: { cookie: cookieOf(r) } })).status, 200);
});

test('قفل ورود: تلاش‌های ناموفق مکرر از یک IP قفل می‌شود (423)', async () => {
  await register('Locky1');
  let last;
  for (let i = 0; i < 6; i++) last = await post('/api/v1/auth/login', { identifier: 'Locky1', password: 'wrong1234' });
  assert.equal(last.status, 423);
});

test('WebSocket: Origin بیگانه رد می‌شود (CSWSH)', async () => {
  const c = await wsConnect({ origin: 'https://evil.example' });
  assert.match(c.rejected || '', /403/);
});

test('WebSocket: شناسهٔ خصوصی هرگز به دیگران نمی‌رسد؛ جعل هویت ممکن نیست', async () => {
  const KEY = 'GuestKeyAAAAAA11';
  const a = await wsConnect();
  a.send({ t: 'auth', userId: KEY, name: 'Alice' });
  const pa = (await a.next('authed')).profile;
  assert.equal(pa.guestKey, KEY);
  assert.notEqual(pa.userId, KEY);

  const b = await wsConnect();
  b.send({ t: 'auth', name: 'Bob' });
  await b.next('authed');
  b.send({ t: 'listUsers' });
  await b.next('users');
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(![...a.raw, ...b.raw].some((x) => x.includes(KEY) && !x.includes('"guestKey"')), 'کلید خصوصی در broadcast نشت کرده');
  assert.ok(!b.raw.some((x) => x.includes(KEY)), 'کلید خصوصی به Bob رسیده');

  // Bob با pid عمومی یا حدس کلید نمی‌تواند Alice شود
  const evil = await wsConnect();
  evil.send({ t: 'auth', userId: pa.userId, name: 'Evil' });
  const pe = (await evil.next('authed')).profile;
  assert.notEqual(pe.userId, pa.userId);
  a.close(); b.close(); evil.close();
});

test('WebSocket: کاربر واردشده هویتش از حساب می‌آید نه از پیام', async () => {
  const cookie = await register('RealAcc1');
  const c = await wsConnect({ cookie });
  c.send({ t: 'auth', userId: 'someoneElse123', name: 'FakeName' });
  const p = (await c.next('authed')).profile;
  assert.equal(p.name, 'RealAcc1');
  assert.equal(p.guestKey, undefined);
  c.close();
});

test('WebSocket: پیام قبل از auth نادیده گرفته می‌شود', async () => {
  const c = await wsConnect();
  c.send({ t: 'leaderboard' });
  await assert.rejects(() => c.next('leaderboard', 400));
  c.close();
});

test('فشرده‌سازی: br و gzip برای فایل بزرگ، بدون فشرده‌سازی برای کوچک', async () => {
  const raw = await fetch(BASE + '/css/big.css', { headers: { 'accept-encoding': 'identity' } });
  const rawLen = (await raw.arrayBuffer()).byteLength;
  assert.equal(raw.headers.get('content-encoding'), null);
  assert.ok(rawLen > 10000);
  for (const enc of ['br', 'gzip']) {
    const r = await fetch(BASE + '/css/big.css', { headers: { 'accept-encoding': enc } });
    assert.equal(r.headers.get('content-encoding'), enc);
    assert.match(r.headers.get('vary') || '', /Accept-Encoding/i);
    const body = await r.text(); // fetch خودش باز می‌کند
    assert.equal(body.length, rawLen);
  }
  const tiny = await fetch(BASE + '/css/tiny.css', { headers: { 'accept-encoding': 'br' } });
  assert.equal(tiny.headers.get('content-encoding'), null);
});

test('ETag و 304 (و ETag جدا برای هر encoding)', async () => {
  const a = await fetch(BASE + '/css/big.css', { headers: { 'accept-encoding': 'br' } });
  const etag = a.headers.get('etag');
  assert.ok(etag);
  const b = await fetch(BASE + '/css/big.css', { headers: { 'accept-encoding': 'br', 'if-none-match': etag } });
  assert.equal(b.status, 304);
  const c = await fetch(BASE + '/css/big.css', { headers: { 'accept-encoding': 'gzip', 'if-none-match': etag } });
  assert.equal(c.status, 200, 'ETag مربوط به br نباید برای gzip معتبر باشد');
  const h = await fetch(BASE + '/', { headers: { 'if-none-match': (await fetch(BASE + '/')).headers.get('etag') } });
  assert.equal(h.status, 304);
});

test('Cache-Control: html همیشه بازبینی، assets کش‌پذیر', async () => {
  assert.equal((await fetch(BASE + '/')).headers.get('cache-control'), 'no-cache');
  assert.match((await fetch(BASE + '/css/big.css')).headers.get('cache-control'), /max-age=3600/);
});

test('robots.txt و sitemap.xml با آدرس همان درخواست ساخته می‌شوند', async () => {
  const robots = await (await fetch(BASE + '/robots.txt')).text();
  assert.match(robots, /Disallow: \/api\//);
  assert.ok(robots.includes(`Sitemap: ${BASE}/sitemap.xml`), robots);
  const r = await fetch(BASE + '/sitemap.xml');
  assert.match(r.headers.get('content-type'), /xml/);
  const xml = await r.text();
  assert.ok(xml.includes(`<loc>${BASE}/online</loc>`) || xml.includes(`<loc>${BASE}/</loc>`), xml.slice(0, 300));
  assert.ok(!xml.includes(':id'));
});
