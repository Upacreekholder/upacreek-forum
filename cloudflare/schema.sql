CREATE TABLE IF NOT EXISTS forum_data (
  path TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS forum_data_updated_at ON forum_data(updated_at);

