/** پیکربندی تحلیل — نسخه اول (تک‌محل، قابل تنظیم) */
export const ANALYSIS_CONFIG = {
  /** Stockfish 19 Lite WASM پین‌شده — فایل محلی داخل پروژه (public/engine) */
  engineWorkerPath: '/engine/stockfish-19-lite-single.js',
  engineVersion: 'Stockfish 19 Lite WASM (v19.0.1, GPLv3)',
  depth: 14,
  movetimeMs: 1200,
  maxGames: 10,
};

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
