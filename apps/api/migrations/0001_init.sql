-- Flarecrawl v1 schema: hashed API keys + crawl job ledger.

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  name TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX api_keys_prefix ON api_keys (prefix);

CREATE TABLE crawl_jobs (
  id TEXT PRIMARY KEY,
  seed_url TEXT NOT NULL,
  status TEXT NOT NULL,
  limit_n INTEGER NOT NULL,
  max_depth INTEGER NOT NULL,
  allow_external INTEGER NOT NULL DEFAULT 0,
  ignore_query INTEGER NOT NULL DEFAULT 0,
  strategy TEXT NOT NULL,
  formats TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  api_key_id TEXT,
  queued INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE crawl_pages (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  url TEXT NOT NULL,
  status_code INTEGER,
  markdown TEXT,
  html_key TEXT,
  links TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (job_id, url)
);

CREATE INDEX crawl_pages_job ON crawl_pages (job_id);
