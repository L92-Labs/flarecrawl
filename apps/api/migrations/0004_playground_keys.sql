-- Per-user playground API keys (raw key wrapped for reuse by Access users).

CREATE TABLE playground_keys (
  email TEXT PRIMARY KEY,
  api_key_id TEXT NOT NULL,
  key_ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL
);
