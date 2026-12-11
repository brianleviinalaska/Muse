import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const scores = sqliteTable("scores", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  score: integer("score").notNull(),
  kills: integer("kills").notNull(),
  level: integer("level").notNull(),
  difficulty: text("difficulty", { enum: ["easy", "normal", "hard"] }).notNull(),
  won: integer("won").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
