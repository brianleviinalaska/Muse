import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc } from "drizzle-orm";
import * as schema from "./schema";

const scoreRow = z.object({
  id: z.number(),
  name: z.string(),
  score: z.number(),
  kills: z.number(),
  level: z.number(),
  difficulty: z.enum(["easy", "normal", "hard"]),
  won: z.boolean(),
  created_at: z.string(),
});

export const Actions = {
  listScores: defineAction({
    description: "Lists the top DOOM high scores, best first.",
    request: z.object({ limit: z.number().int().positive().max(25).default(10) }),
    response: z.object({ scores: z.array(scoreRow) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.scores)
        .orderBy(desc(schema.scores.score), desc(schema.scores.id))
        .limit(args.limit);
      return {
        scores: rows.map((r) => ({
          id: r.id,
          name: r.name,
          score: r.score,
          kills: r.kills,
          level: r.level,
          difficulty: r.difficulty,
          won: r.won === 1,
          created_at: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  submitScore: defineAction({
    description: "Records a finished DOOM run on the high-score table.",
    request: z.object({
      name: z.string().trim().min(1).max(16),
      score: z.number().int().min(0).max(1000000),
      kills: z.number().int().min(0).max(10000),
      level: z.number().int().min(1).max(3),
      difficulty: z.enum(["easy", "normal", "hard"]),
      won: z.boolean(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.scores)
        .values({
          name: args.name.toUpperCase(),
          score: args.score,
          kills: args.kills,
          level: args.level,
          difficulty: args.difficulty,
          won: args.won ? 1 : 0,
        })
        .returning();
      if (!inserted) throw new Error("submitScore: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),
} satisfies ActionsModule;
