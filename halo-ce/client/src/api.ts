// Standalone score storage — no server, no Muse runtime.
// Lifetime stats (best score, best kills, victories, runs) are kept in
// this browser's localStorage on your own computer.

export type Stats = {
  bestScore: number;
  bestKills: number;
  victories: number;
  runs: number;
};

const KEY = "halo-ce-stats";
const EMPTY: Stats = { bestScore: 0, bestKills: 0, victories: 0, runs: 0 };

function readStats(): Stats {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<Stats>;
    return {
      bestScore: typeof parsed.bestScore === "number" ? parsed.bestScore : 0,
      bestKills: typeof parsed.bestKills === "number" ? parsed.bestKills : 0,
      victories: typeof parsed.victories === "number" ? parsed.victories : 0,
      runs: typeof parsed.runs === "number" ? parsed.runs : 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

export const api = {
  async getStats(_args: Record<string, never>): Promise<Stats> {
    return readStats();
  },
  async submitRun(args: {
    score: number;
    kills: number;
    wave: number;
    victory: boolean;
  }): Promise<Stats> {
    const prev = readStats();
    const next: Stats = {
      bestScore: Math.max(prev.bestScore, args.score),
      bestKills: Math.max(prev.bestKills, args.kills),
      victories: prev.victories + (args.victory ? 1 : 0),
      runs: prev.runs + 1,
    };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Private browsing etc. — game still plays, stats just won't persist.
    }
    return next;
  },
};
