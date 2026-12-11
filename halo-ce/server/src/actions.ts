import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { desc } from "drizzle-orm";
import * as schema from "./schema";

const statsResponse = z.object({
  bestScore: z.number(),
  bestKills: z.number(),
  victories: z.number(),
  runs: z.number(),
});

async function loadStats(ctx: Ctx): Promise<z.infer<typeof statsResponse>> {
  const rows = await ctx.db<typeof schema>().select().from(schema.runs).orderBy(desc(schema.runs.id)).limit(500);
  return {
    bestScore: rows.reduce((m, r) => Math.max(m, r.score), 0),
    bestKills: rows.reduce((m, r) => Math.max(m, r.kills), 0),
    victories: rows.filter((r) => r.victory === 1).length,
    runs: rows.length,
  };
}

export const Actions = {
  getStats: defineAction({
    description: "Returns the player's best score, best kill count, victories, and total runs in the Halo CE-style game.",
    request: z.object({}),
    response: statsResponse,
    async handler(ctx): Promise<z.infer<typeof statsResponse>> {
      return loadStats(ctx);
    },
  }),
  submitRun: defineAction({
    description: "Records a finished game run (score, kills, wave reached, victory) and returns updated lifetime stats.",
    request: z.object({
      score: z.number().int().min(0).max(1000000),
      kills: z.number().int().min(0).max(10000),
      wave: z.number().int().min(0).max(100),
      victory: z.boolean(),
    }),
    response: statsResponse,
    async handler(ctx, args): Promise<z.infer<typeof statsResponse>> {
      await ctx.db<typeof schema>().insert(schema.runs).values({
        score: args.score,
        kills: args.kills,
        wave: args.wave,
        victory: args.victory ? 1 : 0,
      });
      ctx.invalidateQueries();
      return loadStats(ctx);
    },
  }),
} satisfies ActionsModule;
