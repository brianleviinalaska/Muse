ALTER TABLE tasks ADD COLUMN due_time text;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN due_time_is_custom integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE categories ADD COLUMN default_due_time text;
--> statement-breakpoint
ALTER TABLE check_log ADD COLUMN due_time text;
