import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #c75b26");

export const avatarConfigSchema = z.object({
  character: z.enum(["phoenix", "owl", "fox", "cat", "robot", "bear"]),
  bodyColor: hex,
  bellyColor: hex,
  accentColor: hex,
  detailColor: hex,
  eyeColor: hex,
  crest: z.enum(["tuft", "mohawk", "spiky", "curly", "horns", "none"]),
  wings: z.enum(["spread", "down", "wave", "hidden"]),
  tail: z.enum(["fanned", "long", "curled", "short", "none"]),
  pattern: z.enum(["none", "feathers", "spots", "stripes", "stars"]),
  eyes: z.enum(["round", "happy", "wink", "sleepy", "star", "heart", "dot"]),
  brows: z.enum(["none", "soft", "bold", "raised", "worried"]),
  mouth: z.enum(["smile", "grin", "open", "flat", "smirk", "cat"]),
  blush: z.boolean(),
  freckles: z.boolean(),
  whiskers: z.boolean(),
  outfit: z.enum(["none", "hoodie", "tee", "jacket", "vest", "scarf", "bowtie"]),
  outfitColor: hex,
  headwear: z.enum(["none", "cap", "beanie", "crown", "bow", "flower"]),
  headwearColor: hex,
  eyewear: z.enum(["none", "glasses", "sunglasses", "monocle"]),
  eyewearColor: hex,
  headphones: z.boolean(),
  headphoneColor: hex,
  necklace: z.boolean(),
  bgType: z.enum(["solid", "gradient", "dots", "stars", "rings", "rays", "checker", "hills"]),
  bgColor: hex,
  bgColor2: hex,
  frame: z.enum(["rounded", "circle", "squircle", "square", "arch"]),
  showName: z.boolean(),
  displayName: z.string().max(24),
  scale: z.number().int().min(70).max(115),
  headSize: z.number().int().min(80).max(122),
  eyeSize: z.number().int().min(70).max(140),
  wingSpread: z.number().int().min(0).max(100),
  tailFan: z.number().int().min(0).max(100),
  offsetY: z.number().int().min(-30).max(30),
});

export type AvatarConfig = z.infer<typeof avatarConfigSchema>;

const savedAvatar = z.object({
  id: z.number(),
  name: z.string(),
  config: avatarConfigSchema,
  updated_at: z.string(),
});

/** Plain-words description of a design, so Muse's agent can recreate it exactly. */
function describeConfig(c: AvatarConfig): string {
  const parts = [
    `a matte clay-sculpted 3D ${c.character} avatar, front-facing, full body visible, soft studio lighting on a low grey oval platform`,
    "rounded merged head and pear-shaped body with no neck gap, full cheeks, small dark bead eyes, thick sculpted forms with softly incised overlapping feather/fur scallops and a fine matte clay surface",
    `body color ${c.bodyColor}, belly color ${c.bellyColor}, accent color ${c.accentColor}, detail/beak color ${c.detailColor}`,
    c.crest === "none" ? "no crest" : `${c.crest} crest`,
    c.wings === "hidden" ? "wings/arms hidden" : `wings/arms ${c.wings}`,
    c.tail === "none" ? "no tail" : `${c.tail} tail`,
    c.pattern === "none" ? "no body pattern" : `${c.pattern} body pattern`,
    `${c.eyes} eyes (eye color ${c.eyeColor}), ${c.mouth} mouth`,
    c.brows === "none" ? "no brows" : `${c.brows} brows`,
    c.blush ? "with blush" : "",
    c.freckles ? "with freckles" : "",
    c.whiskers ? "with whiskers" : "",
    c.outfit === "none" ? "no outfit" : `wearing a ${c.outfit} in ${c.outfitColor}`,
    c.headwear === "none" ? "no headwear" : `wearing a ${c.headwear} in ${c.headwearColor}`,
    c.eyewear === "none" ? "no eyewear" : `wearing ${c.eyewear} in ${c.eyewearColor}`,
    c.headphones
      ? `wearing over-ear headphones in ${c.headphoneColor}`
      : "NOT wearing headphones",
    c.necklace ? "with a necklace" : "",
    c.bgType === "solid"
      ? `on a solid ${c.bgColor} background`
      : `on a ${c.bgType} background (${c.bgColor} with ${c.bgColor2})`,
  ].filter(Boolean);
  return parts.join(", ");
}

const museAvatarStatus = z.object({
  status: z.enum(["none", "pending", "applied", "failed"]),
  message: z.string().nullable(),
  updated_at: z.string().nullable(),
});

function parseConfig(raw: string) {
  const parsed = avatarConfigSchema.safeParse(JSON.parse(raw) as unknown);
  return parsed.success ? parsed.data : null;
}

export const Actions = {
  listSaved: defineAction({
    description: "Lists the user's saved avatar designs, most recently updated first.",
    request: z.object({}),
    response: z.object({ avatars: z.array(savedAvatar) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.savedAvatars)
        .orderBy(desc(schema.savedAvatars.updatedAt));
      const avatars = rows.flatMap((row) => {
        const config = parseConfig(row.config);
        return config
          ? [{ id: row.id, name: row.name, config, updated_at: row.updatedAt.toISOString() }]
          : [];
      });
      return { avatars };
    },
  }),

  saveAvatar: defineAction({
    description:
      "Saves an avatar design under a name, updating the existing design when an id is given.",
    request: z.object({
      id: z.number().int().positive().nullable(),
      name: z.string().trim().min(1, "Give this look a name first.").max(60),
      config: avatarConfigSchema,
    }),
    response: z.object({ avatar: savedAvatar }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const configJson = JSON.stringify(args.config);
      let row: typeof schema.savedAvatars.$inferSelect | undefined;
      if (args.id != null) {
        const [updated] = await db
          .update(schema.savedAvatars)
          .set({ name: args.name, config: configJson, updatedAt: now })
          .where(eq(schema.savedAvatars.id, args.id))
          .returning();
        row = updated;
      }
      if (!row) {
        const [inserted] = await db
          .insert(schema.savedAvatars)
          .values({ name: args.name, config: configJson, createdAt: now, updatedAt: now })
          .returning();
        row = inserted;
      }
      if (!row) throw new Error("Could not save this look. Try again.");
      ctx.invalidateQueries();
      return {
        avatar: {
          id: row.id,
          name: row.name,
          config: args.config,
          updated_at: row.updatedAt.toISOString(),
        },
      };
    },
  }),

  deleteAvatar: defineAction({
    description: "Deletes one saved avatar design by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.savedAvatars).where(eq(schema.savedAvatars.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  applyToMuse: defineAction({
    description:
      "Sets Muse's own avatar to the current design: stores the rendered image and asks Muse's agent to apply it as the Muse avatar.",
    request: z.object({
      config: avatarConfigSchema,
      imagePngBase64: z.string().min(100).max(8_000_000),
    }),
    response: z.object({ status: z.literal("pending"), request_id: z.string() }),
    async handler(ctx, args): Promise<{ status: "pending"; request_id: string }> {
      const db = ctx.db<typeof schema>();
      const requestId = crypto.randomUUID();
      const description = describeConfig(args.config);
      const blobKey = "muse-avatar/current.png";
      const bytes = Uint8Array.from(atob(args.imagePngBase64), (ch) => ch.charCodeAt(0));
      await ctx.blobs.put(blobKey, bytes, { contentType: "image/png" });
      const now = new Date();
      const row = {
        id: 1,
        requestId,
        status: "pending" as const,
        config: JSON.stringify(args.config),
        description,
        imageBlobKey: blobKey,
        taskId: null,
        message: null,
        updatedAt: now,
      };
      await db
        .insert(schema.museAvatarState)
        .values(row)
        .onConflictDoUpdate({ target: schema.museAvatarState.id, set: row });

      const spawned = await ctx.agent.spawnTask(
        [
          "The user just tapped \"Use this avatar for Muse\" in their Avatar Customization space and wants Muse's own avatar changed to the design they made there. This is their explicit request to change your (Muse's) avatar — carry it out now.",
          "",
          `Design: ${description}.`,
          "",
          "Steps:",
          `1. Call the avatar-customization space action "getPendingMuseAvatar" with { "request_id": "${requestId}" } to get a download URL for the exact rendered PNG of the design.`,
          "2. Download that PNG to a local file (for example ~/workspace/muse-avatar-from-space.png).",
          "3. Use the Muse avatar creation/edit tool to set Muse's avatar to that exact image/design — same character, colors, accessories, headphones state, and background. Do not substitute a different look.",
          "4. Then report the outcome by calling the space action named in the return instructions with the same request_id, success true/false, and a short message.",
          "If the avatar tool is unavailable or fails, report success false with the reason instead of claiming it worked.",
        ].join("\n"),
        { expectsAction: "reportMuseAvatarResult", dedupeKey: `muse-avatar-${requestId}` },
      );

      if (!spawned.ok) {
        await db
          .update(schema.museAvatarState)
          .set({ status: "failed", message: spawned.error, updatedAt: new Date() })
          .where(eq(schema.museAvatarState.id, 1));
        ctx.invalidateQueries();
        throw new Error(`Muse couldn't be reached to change the avatar: ${spawned.error}`);
      }
      await db
        .update(schema.museAvatarState)
        .set({ taskId: spawned.taskId, updatedAt: new Date() })
        .where(eq(schema.museAvatarState.id, 1));
      ctx.invalidateQueries();
      return { status: "pending", request_id: requestId };
    },
  }),

  getMuseAvatarStatus: defineAction({
    description: "Reports whether the latest design sent to Muse has been applied as Muse's avatar.",
    request: z.object({}),
    response: museAvatarStatus,
    async handler(ctx): Promise<z.infer<typeof museAvatarStatus>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.museAvatarState).where(eq(schema.museAvatarState.id, 1));
      if (!row) return { status: "none", message: null, updated_at: null };
      // Reconcile a task that ended without reporting back.
      if (row.status === "pending" && row.taskId) {
        const task = await ctx.agent.status(row.taskId);
        if (task.status === "failed" || (task.status === "completed" && task.returnContractStatus === "unsatisfied")) {
          const message =
            task.finalResponse ?? task.failureReason ?? "Muse didn't finish changing the avatar. Try again.";
          await db
            .update(schema.museAvatarState)
            .set({ status: "failed", message, updatedAt: new Date() })
            .where(eq(schema.museAvatarState.id, 1));
          ctx.invalidateQueries();
          return { status: "failed", message, updated_at: new Date().toISOString() };
        }
      }
      return {
        status: row.status,
        message: row.message,
        updated_at: row.updatedAt.toISOString(),
      };
    },
  }),

  getPendingMuseAvatar: defineAction({
    description:
      "Returns the pending Muse-avatar design (description and rendered PNG URL) for the agent applying it.",
    request: z.object({ request_id: z.string().min(1) }),
    response: z.object({
      description: z.string(),
      config: avatarConfigSchema,
      image_url: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.museAvatarState).where(eq(schema.museAvatarState.id, 1));
      if (!row || row.requestId !== args.request_id) {
        throw new Error("That avatar request is no longer current.");
      }
      const config = parseConfig(row.config);
      if (!config) throw new Error("The stored design could not be read.");
      const imageUrl = row.imageBlobKey ? await ctx.blobs.getUrl(row.imageBlobKey) : null;
      return { description: row.description, config, image_url: imageUrl };
    },
  }),

  reportMuseAvatarResult: defineAction({
    description: "Records whether Muse's avatar was successfully changed to the requested design.",
    request: z.object({
      request_id: z.string().min(1),
      success: z.boolean(),
      message: z.string().max(500),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.museAvatarState).where(eq(schema.museAvatarState.id, 1));
      if (!row || row.requestId !== args.request_id) return { ok: false };
      await db
        .update(schema.museAvatarState)
        .set({
          status: args.success ? "applied" : "failed",
          message: args.message,
          updatedAt: new Date(),
        })
        .where(eq(schema.museAvatarState.id, 1));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
