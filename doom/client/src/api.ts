// Standalone high-score storage — no server, no Muse runtime.
// Scores are kept in this browser's localStorage on your own computer,
// with the same shape the Muse version kept in its database.

export type Difficulty = "easy" | "normal" | "hard";

export interface ScoreRow {
  id: number;
  name: string;
  score: number;
  kills: number;
  level: number;
  difficulty: Difficulty;
  won: boolean;
  created_at: string;
}

const KEY = "doom-high-scores-v1";

function readScores(): ScoreRow[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ScoreRow =>
        typeof r === "object" && r !== null &&
        typeof (r as ScoreRow).id === "number" &&
        typeof (r as ScoreRow).name === "string" &&
        typeof (r as ScoreRow).score === "number",
    );
  } catch {
    return [];
  }
}

function sorted(rows: ScoreRow[]): ScoreRow[] {
  return [...rows].sort((a, b) => b.score - a.score || b.id - a.id);
}

export const api = {
  async listScores(args: { limit: number }): Promise<{ scores: ScoreRow[] }> {
    const limit = Math.min(25, Math.max(1, Math.floor(args.limit) || 10));
    return { scores: sorted(readScores()).slice(0, limit) };
  },

  async submitScore(args: {
    name: string;
    score: number;
    kills: number;
    level: number;
    difficulty: Difficulty;
    won: boolean;
  }): Promise<{ id: number }> {
    const name = args.name.trim().toUpperCase().slice(0, 16);
    if (!name) throw new Error("Enter a name for the score table.");
    const rows = readScores();
    const id = rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    const row: ScoreRow = {
      id,
      name,
      score: Math.min(1000000, Math.max(0, Math.floor(args.score))),
      kills: Math.min(10000, Math.max(0, Math.floor(args.kills))),
      level: Math.min(3, Math.max(1, Math.floor(args.level))),
      difficulty: args.difficulty,
      won: args.won,
      created_at: new Date().toISOString(),
    };
    try {
      // Keep the best 100 runs so storage stays small.
      localStorage.setItem(KEY, JSON.stringify(sorted([...rows, row]).slice(0, 100)));
    } catch {
      throw new Error("Could not save score in this browser.");
    }
    return { id };
  },
};
