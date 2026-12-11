import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const savedAvatars = sqliteTable("saved_avatars", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  config: text("config").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Singleton row (id = 1): the latest "Use this avatar for Muse" request and
// whether Muse's agent has applied it yet.
export const museAvatarState = sqliteTable("muse_avatar_state", {
  id: integer("id").primaryKey(),
  requestId: text("request_id").notNull(),
  status: text("status", { enum: ["pending", "applied", "failed"] }).notNull(),
  config: text("config").notNull(),
  description: text("description").notNull(),
  imageBlobKey: text("image_blob_key"),
  taskId: text("task_id"),
  message: text("message"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
