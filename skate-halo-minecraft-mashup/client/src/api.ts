// Standalone score storage — no server, no Muse runtime.
// Best run is kept in this browser's localStorage on your own computer.

export type BestScore = {
  score: number;
  wave: number;
  kills: number;
  tricks: number;
};

const KEY = "ringworld-skate-best";

function readBest(): BestScore | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BestScore;
    if (typeof parsed?.score !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

export const api = {
  async getBest(_args: Record<string, never>): Promise<{ best: BestScore | null }> {
    return { best: readBest() };
  },
  async saveScore(args: BestScore): Promise<{ best: BestScore; isNewBest: boolean }> {
    const prev = readBest();
    const isNewBest = !prev || args.score > prev.score;
    const best = isNewBest ? args : prev;
    try {
      localStorage.setItem(KEY, JSON.stringify(best));
    } catch {
      // Private browsing etc. — game still plays, score just won't persist.
    }
    return { best, isNewBest };
  },
};
