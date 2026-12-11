import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  // Slug of a user-created category from the categories table, or "" for
  // no category. There are no preset categories.
  category: text("category").notNull().default(""),
  priority: text("priority", { enum: ["low", "normal", "high"] })
    .notNull()
    .default("normal"),
  status: text("status", { enum: ["todo", "doing", "blocked", "done"] })
    .notNull()
    .default("todo"),
  // Weekly due day: 0 = Sunday … 6 = Saturday (JS getDay convention), or
  // null for no due day. This is only the task's own override: when
  // dueIsCustom is false the task inherits its category's default due
  // day instead, and this column is ignored.
  dueWeekday: integer("due_weekday"),
  dueIsCustom: integer("due_is_custom", { mode: "boolean" })
    .notNull()
    .default(false),
  // Weekly due time on the due day, "HH:MM" 24-hour, or null for no due
  // time (due at end of the due day). Like dueWeekday this is only the
  // task's own override: when dueTimeIsCustom is false the task inherits
  // its category's default due time instead.
  dueTime: text("due_time"),
  dueTimeIsCustom: integer("due_time_is_custom", { mode: "boolean" })
    .notNull()
    .default(false),
  position: integer("position").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  color: text("color").notNull().default("#38bdf8"),
  // Default weekly due day for tasks in this category (0 = Sunday …
  // 6 = Saturday), or null for no default. Tasks inherit it unless they
  // have their own custom due day.
  defaultDueWeekday: integer("default_due_weekday"),
  // Default weekly due time for tasks in this category, "HH:MM" 24-hour,
  // or null for no default. Tasks inherit it unless they have their own
  // custom due time.
  defaultDueTime: text("default_due_time"),
  position: integer("position").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One row per automatic Sunday 5pm reset (manual resets are not logged).
export const weeklyResets = sqliteTable("weekly_resets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  resetAt: integer("reset_at", { mode: "timestamp_ms" }).notNull(),
  checkedCount: integer("checked_count").notNull().default(0),
  overdueCount: integer("overdue_count").notNull().default(0),
});

// What was checked at a weekly reset. Titles are snapshotted so the log
// survives later edits or deletions of the task.
export const checkLog = sqliteTable("check_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  resetId: integer("reset_id").notNull(),
  kind: text("kind", { enum: ["task", "step"] }).notNull(),
  taskTitle: text("task_title").notNull(),
  itemTitle: text("item_title").notNull(),
  dueWeekday: integer("due_weekday"),
  dueTime: text("due_time"),
  overdue: integer("overdue", { mode: "boolean" }).notNull().default(false),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const subtasks = sqliteTable("subtasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  taskId: integer("task_id").notNull(),
  title: text("title").notNull(),
  done: integer("done", { mode: "boolean" }).notNull().default(false),
  position: integer("position").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  // When the step was checked, so the weekly log can tell whether it was
  // finished after the task's due day. Cleared when unchecked or reset.
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }),
});
