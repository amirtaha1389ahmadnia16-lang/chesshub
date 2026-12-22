#!/usr/bin/env node
/* ♛ ChessHub — ساخت/لغو ادمین
   استفاده:
     node scripts/make-admin.js "نام حساب"          ← ادمین می‌کند
     node scripts/make-admin.js "نام حساب" --remove ← از ادمین درمی‌آورد
*/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const FILE = path.join(SERVER_DIR, 'data', 'accounts.json');
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

const name = process.argv[2];
const remove = process.argv.includes('--remove');
if (!name) {
  console.log('استفاده: node scripts/make-admin.js "نام حساب" [--remove]');
  process.exit(1);
}
let db = { v: 1, accounts: {} };
try {
  db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (!db.accounts) db.accounts = {};
} catch {
  console.error('✗ فایل حساب‌ها نیست — اول با آن نام یک‌بار در سایت ثبت‌نام کن:', FILE);
  process.exit(1);
}
const key = Object.keys(db.accounts).find((k) => norm(k) === norm(name));
if (!key) {
  console.error('✗ حساب «' + name + '» پیدا نشد. اول در سایت ثبت‌نامش کن.');
  console.log('   حساب‌های موجود:', Object.keys(db.accounts).join(' , ') || '—هیچ—');
  process.exit(1);
}
db.accounts[key].isAdmin = !remove;
fs.mkdirSync(path.dirname(FILE), { recursive: true });
const tmp = FILE + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(db));
fs.renameSync(tmp, FILE);
console.log((remove ? '✓ «' : '✅ «') + key + '» ' + (remove ? 'از مدیریت درآمد.' : 'ادمین شد — حالا در پنل ادمین واردش کن.'));
