CREATE TABLE muse_avatar_state (
  id INTEGER PRIMARY KEY,
  request_id TEXT NOT NULL,
  status TEXT NOT NULL,
  config TEXT NOT NULL,
  description TEXT NOT NULL,
  image_blob_key TEXT,
  task_id TEXT,
  message TEXT,
  updated_at INTEGER NOT NULL
);
