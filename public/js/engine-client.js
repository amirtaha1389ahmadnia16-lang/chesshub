/**
 * کلاینت موتور Stockfish — Worker کلاسیک با فایل WASM محلی پروژه (بدون CDN).
 * یک تحلیل هم‌زمان؛ لغو با stop → bestmove جزئی → Promise حل می‌شود.
 */
import { ANALYSIS_CONFIG } from './config.js';

export class EngineClient {
  constructor() {
    this.status = 'idle';
    this.version = '';
    this.worker = null;
    this.initPromise = null;
    this.current = null;
  }

  ensureReady() {
    if (this.status === 'ready') return Promise.resolve();
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(ANALYSIS_CONFIG.engineWorkerPath);
      } catch {
        this.status = 'error';
        reject(new Error('راه‌اندازی موتور ممکن نشد.'));
        return;
      }
      this.worker = worker;
      this.status = 'loading';

      const timeout = setTimeout(() => {
        this.status = 'error';
        reject(new Error('راه‌اندازی موتور بیش از حد طول کشید.'));
      }, 60000);

      const handler = (ev) => {
        const data = String(ev.data);
        const idName = data.match(/^id name (.+)$/m);
        if (idName) this.version = idName[1];
        if (data.includes('uciok')) {
          worker.postMessage('setoption name MultiPV value 1');
          worker.postMessage('isready');
        }
        if (data.includes('readyok')) {
          clearTimeout(timeout);
          this.status = 'ready';
          worker.addEventListener('message', (e) => this.onMessage(e));
          resolve();
        }
      };
      worker.addEventListener('message', handler);
      worker.onerror = () => {
        clearTimeout(timeout);
        this.status = 'error';
        reject(new Error('بارگذاری فایل موتور ناموفق بود.'));
      };
      worker.postMessage('uci');
    });
    return this.initPromise;
  }

  onMessage(ev) {
    if (!this.current) return;
    const data = String(ev.data);

    for (const line of data.split('\n')) {
      const m = line.match(/info depth (\d+)[\s\S]*?score (cp|mate) (-?\d+)/);
      if (m) {
        this.current.last = {
          cp: m[2] === 'cp' ? Number(m[3]) : null,
          mateIn: m[2] === 'mate' ? Number(m[3]) : null,
          bestMove: this.current.last.bestMove,
          depth: Number(m[1]),
        };
      }
      const pv = line.match(/ pv ([a-h][1-8][a-h][1-8][qrbn]?)/);
      if (pv) this.current.last.bestMove = pv[1] ?? null;
    }

    const bm = data.match(/^bestmove (?:([a-h][1-8][a-h][1-8][qrbn]?)|\(none\))/m);
    if (bm) {
      const result = { ...this.current.last, bestMove: bm[1] ?? null };
      const { resolve } = this.current;
      this.current = null;
      this.status = 'ready';
      resolve(result);
    }
  }

  analyze(fen, depth = ANALYSIS_CONFIG.depth, movetimeMs = ANALYSIS_CONFIG.movetimeMs) {
    if (!this.worker || this.status !== 'ready') {
      return Promise.reject(new Error('موتور آماده نیست.'));
    }
    if (this.current) {
      return Promise.reject(new Error('تحلیل دیگری در جریان است.'));
    }
    this.status = 'analyzing';
    return new Promise((resolve, reject) => {
      this.current = { resolve, reject, last: { cp: 0, mateIn: null, bestMove: null, depth: 0 } };
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go depth ${depth} movetime ${movetimeMs}`);
    });
  }

  stop() {
    if (this.current) this.worker.postMessage('stop');
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    this.current = null;
    this.status = 'idle';
    this.initPromise = null;
  }
}
