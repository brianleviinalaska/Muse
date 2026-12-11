import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const collections = sqliteTable("collections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const photos = sqliteTable("photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  filename: text("filename").notNull(),
  blobKey: text("blob_key").notNull(),
  mimeType: text("mime_type").notNull(),
  width: integer("width").notNull().default(0),
  height: integer("height").notNull().default(0),
  fileSize: integer("file_size").notNull().default(0),
  rating: integer("rating").notNull().default(0),
  flag: text("flag", { enum: ["none", "pick", "reject"] }).notNull().default("none"),
  colorLabel: text("color_label", {
    enum: ["none", "red", "yellow", "green", "blue", "purple"],
  })
    .notNull()
    .default("none"),
  title: text("title").notNull().default(""),
  caption: text("caption").notNull().default(""),
  keywords: text("keywords").notNull().default(""),
  copyright: text("copyright").notNull().default(""),
  location: text("location").notNull().default(""),
  collectionId: integer("collection_id"),
  edits: text("edits").notNull().default("{}"),
  snapshots: text("snapshots").notNull().default("[]"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
