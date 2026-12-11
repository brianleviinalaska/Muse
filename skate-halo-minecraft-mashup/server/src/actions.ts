import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc } from "drizzle-orm";
import * as schema from "./schema";

const bestShape = z.object({
  score: z.number(),
  wave: z.number(),
  kills: z.number(),
  tricks: z.number(),
});

export const Actions = {
  getBest: defineAction({
    description: "Returns the player's best saved mashup run, or null if none yet.",
    request: z.object({}),
    response: z.object({ best: bestShape.nullable() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.scores)
        .orderBy(desc(schema.scores.score))
        .limit(1);
      const row = rows[0];
      return {
        best: row
          ? { score: row.score, wave: row.wave, kills: row.kills, tricks: row.tricks }
          : null,
      };
    },
  }),

  saveScore: defineAction({
    description: "Saves a finished run and returns the best score so far.",
    request: z.object({
      score: z.number().int().min(0).max(10000000),
      wave: z.number().int().min(1).max(999),
      kills: z.number().int().min(0).max(100000),
      tricks: z.number().int().min(0).max(100000),
    }),
    response: z.object({ best: bestShape, isNewBest: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const before = await db
        .select()
        .from(schema.scores)
        .orderBy(desc(schema.scores.score))
        .limit(1);
      const prevBest = before[0]?.score ?? -1;
      await db.insert(schema.scores).values({
        score: args.score,
        wave: args.wave,
        kills: args.kills,
        tricks: args.tricks,
      });
      ctx.invalidateQueries();
      const best =
        args.score >= prevBest
          ? { score: args.score, wave: args.wave, kills: args.kills, tricks: args.tricks }
          : {
              score: before[0]?.score ?? args.score,
              wave: before[0]?.wave ?? args.wave,
              kills: before[0]?.kills ?? args.kills,
              tricks: before[0]?.tricks ?? args.tricks,
            };
      return { best, isNewBest: args.score > prevBest };
    },
  }),
} satisfies ActionsModule;
