-- Issued customer keys (src/keys.ts). Safe to run more than once.
CREATE TABLE IF NOT EXISTS keys (
  key_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  monthly_limit INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS usage (
  key_hash TEXT NOT NULL,
  month TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (key_hash, month)
);
