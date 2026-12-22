/**
 * ChessHub — fs-safe.js
 * ------------------------------------------------------------
 * نوشتن امن فایل‌های JSON:
 *  • atomicWriteJson: فایل موقتِ یکتا + rename (قطع برق/کرش فایل را خراب نمی‌کند)
 *  • withFileLock: صف سریالِ عملیات «بخوان ← تغییر بده ← بنویس» روی یک فایل
 *    (جلوگیری از race condition وقتی چند درخواست هم‌زمان می‌رسند)
 */
import { writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export async function atomicWriteJson(file, value, pretty = false) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, pretty ? 2 : 0), 'utf8');
    await rename(tmp, file);
  } catch (e) {
    try { await unlink(tmp); } catch { /* نبود */ }
    throw e;
  }
}

const queues = new Map(); // file → آخرین promise در صف

export function withFileLock(file, fn) {
  const prev = queues.get(file) || Promise.resolve();
  const run = prev.then(fn, fn);
  // صف هیچ‌وقت به‌خاطر خطای یک عملیات متوقف نمی‌شود
  const tail = run.catch(() => {});
  queues.set(file, tail);
  tail.then(() => { if (queues.get(file) === tail) queues.delete(file); });
  return run;
}
