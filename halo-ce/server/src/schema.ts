import { integer, sqliteTable } from "drizzle-orm/sqlite-core";

export const runs = sqliteTable("runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  score: integer("score").notNull(),
  kills: integer("kills").notNull(),
  wave: integer("wave").notNull(),
  victory: integer("victory").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
