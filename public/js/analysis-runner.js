/**
 * ارکستراسیون تحلیل 10 بازی سمت کلاینت — ترتیبی، پیشرفت‌محور، قابل لغو.
 */
import { analyzeGame, buildPlayerReport, scoreToCpWhite } from './analysis/index.js';
import { START_FEN } from './config.js';

export class AnalysisRunner {
  constructor(games, client, events) {
    this.games = games;
    this.client = client;
    this.events = events;
    this.canceled = false;
    this.donePlys = 0;
    this.totalPlys = games.reduce((s, g) => s + g.fens.length + 1, 0);
  }

  cancel() {
    this.canceled = true;
    this.client.stop();
  }

  async run() {
    const analyses = [];

    for (let gi = 0; gi < this.games.length; gi++) {
      const g = this.games[gi];
      if (this.canceled) return null;

      const meta = {
        id: g.id,
        platform: g.platform,
        opponentUsername: g.opponentUsername,
        playerColor: g.playerColor,
        result: g.result,
        timeClass: g.timeClass,
        playedAt: g.playedAt,
      };
      const moves = g.moves.map((uci, k) => ({
        ply: k + 1,
        uci,
        san: g.sans[k] ?? '?',
        color: k % 2 === 0 ? 'w' : 'b',
        fenAfter: g.fens[k] ?? START_FEN,
      }));

      const fensAll = [START_FEN, ...g.fens];
      const evals = [];

      try {
        for (let ply = 0; ply < fensAll.length; ply++) {
          if (this.canceled) return null;
          const fen = fensAll[ply];
          const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
          const r = await this.client.analyze(fen);
          evals.push({
            ply,
            fen,
            cpWhite: scoreToCpWhite(r.cp, r.mateIn, turn),
            bestMoveUci: r.bestMove,
            depth: r.depth,
          });
          this.donePlys++;
          this.events.onProgress({
            gameIdx: gi,
            totalGames: this.games.length,
            donePlys: this.donePlys,
            totalPlys: this.totalPlys,
          });
        }
      } catch (e) {
        this.events.onError(e instanceof Error ? e : new Error('خطای موتور'), gi);
        return null;
      }

      const analysis = analyzeGame({ meta, moves, evals });
      analyses.push(analysis);
      this.events.onGameDone(gi, analysis);
    }

    return { analyses, report: buildPlayerReport(analyses) };
  }
}
