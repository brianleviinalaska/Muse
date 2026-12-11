DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  score INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  wave INTEGER NOT NULL,
  victory INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
