ALTER TABLE categories ADD COLUMN default_due_weekday INTEGER;
--> statement-breakpoint
ALTER TABLE tasks ADD COLUMN due_is_custom INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE tasks SET due_is_custom = 1 WHERE due_weekday IS NOT NULL;
--> statement-breakpoint
UPDATE tasks SET category = '' WHERE category IN ('devices', 'software', 'network', 'accounts', 'backup', 'projects', 'other');
