import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

const photoShape = z.object({
  id: z.number(),
  filename: z.string(),
  url: z.string(),
  mimeType: z.string(),
  width: z.number(),
  height: z.number(),
  fileSize: z.number(),
  rating: z.number(),
  flag: z.enum(["none", "pick", "reject"]),
  colorLabel: z.enum(["none", "red", "yellow", "green", "blue", "purple"]),
  title: z.string(),
  caption: z.string(),
  keywords: z.string(),
  copyright: z.string(),
  location: z.string(),
  collectionId: z.number().nullable(),
  edits: z.string(),
  snapshots: z.string(),
  createdAt: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });

export const Actions = {
  listCatalog: defineAction({
    description: "Lists every photo and collection in the Lightroom catalog with image URLs and saved edits.",
    request: z.object({}),
    response: z.object({
      photos: z.array(photoShape),
      collections: z.array(z.object({ id: z.number(), name: z.string() })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.photos).orderBy(asc(schema.photos.id));
      const cols = await db.select().from(schema.collections).orderBy(asc(schema.collections.name));
      const photos = await Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          filename: row.filename,
          url: await ctx.blobs.getUrl(row.blobKey),
          mimeType: row.mimeType,
          width: row.width,
          height: row.height,
          fileSize: row.fileSize,
          rating: row.rating,
          flag: row.flag,
          colorLabel: row.colorLabel,
          title: row.title,
          caption: row.caption,
          keywords: row.keywords,
          copyright: row.copyright,
          location: row.location,
          collectionId: row.collectionId,
          edits: row.edits,
          snapshots: row.snapshots,
          createdAt: row.createdAt.toISOString(),
        })),
      );
      return { photos, collections: cols.map((c) => ({ id: c.id, name: c.name })) };
    },
  }),

  importPhoto: defineAction({
    description: "Imports one photo file into the catalog, storing its bytes and basic file information.",
    request: z.object({
      filename: z.string().trim().min(1).max(255),
      dataBase64: z.string().min(1).max(24_000_000),
      mimeType: z.string().trim().min(1).max(100),
      width: z.number().int().min(0).max(100000),
      height: z.number().int().min(0).max(100000),
      fileSize: z.number().int().min(0).max(100_000_000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (!args.mimeType.startsWith("image/")) {
        throw new Error("Only image files can be imported.");
      }
      const bytes = Buffer.from(args.dataBase64, "base64");
      if (bytes.length === 0) throw new Error("That file was empty.");
      const ext = args.mimeType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "jpg";
      const key = `photos/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.photos)
        .values({
          filename: args.filename,
          blobKey: key,
          mimeType: args.mimeType,
          width: args.width,
          height: args.height,
          fileSize: args.fileSize || bytes.length,
        })
        .returning({ id: schema.photos.id });
      if (!inserted) throw new Error("Import failed.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updatePhoto: defineAction({
    description: "Updates a photo's rating, flag, color label, metadata, or collection.",
    request: z.object({
      id: z.number().int().positive(),
      rating: z.number().int().min(0).max(5).optional(),
      flag: z.enum(["none", "pick", "reject"]).optional(),
      colorLabel: z.enum(["none", "red", "yellow", "green", "blue", "purple"]).optional(),
      title: z.string().max(200).optional(),
      caption: z.string().max(2000).optional(),
      keywords: z.string().max(1000).optional(),
      copyright: z.string().max(200).optional(),
      location: z.string().max(200).optional(),
      collectionId: z.number().int().positive().nullable().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const { id, ...patch } = args;
      await db.update(schema.photos).set(patch).where(eq(schema.photos.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveEdits: defineAction({
    description: "Saves a photo's Develop settings and snapshots as JSON.",
    request: z.object({
      id: z.number().int().positive(),
      edits: z.string().max(30000),
      snapshots: z.string().max(100000).optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.photos)
        .set({
          edits: args.edits,
          ...(args.snapshots !== undefined ? { snapshots: args.snapshots } : {}),
        })
        .where(eq(schema.photos.id, args.id));
      return { ok: true };
    },
  }),

  deletePhoto: defineAction({
    description: "Removes a photo from the catalog and deletes its stored file.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.photos).where(eq(schema.photos.id, args.id));
      if (row) {
        await ctx.blobs.delete(row.blobKey).catch(() => undefined);
        await db.delete(schema.photos).where(eq(schema.photos.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createCollection: defineAction({
    description: "Creates a named collection for organizing photos.",
    request: z.object({ name: z.string().trim().min(1).max(80) }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.collections)
        .values({ name: args.name })
        .returning({ id: schema.collections.id });
      if (!inserted) throw new Error("Could not create the collection.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteCollection: defineAction({
    description: "Deletes a collection; its photos stay in the catalog unassigned.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.photos)
        .set({ collectionId: null })
        .where(eq(schema.photos.collectionId, args.id));
      await db.delete(schema.collections).where(eq(schema.collections.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
