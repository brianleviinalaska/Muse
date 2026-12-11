ALTER TABLE tasks ADD COLUMN due_weekday INTEGER;
--> statement-breakpoint
UPDATE tasks SET due_weekday = CAST(strftime('%w', due_date) AS INTEGER) WHERE due_date IS NOT NULL;
--> statement-breakpoint
ALTER TABLE subtasks ADD COLUMN checked_at INTEGER;
--> statement-breakpoint
CREATE TABLE weekly_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reset_at INTEGER NOT NULL,
  checked_count INTEGER NOT NULL DEFAULT 0,
  overdue_count INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE check_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reset_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  task_title TEXT NOT NULL,
  item_title TEXT NOT NULL,
  due_weekday INTEGER,
  overdue INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER
);
