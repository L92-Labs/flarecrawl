-- Firecrawl-shaped surface: job kinds, monitors, usage, sessions.

ALTER TABLE crawl_jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'crawl';
ALTER TABLE crawl_jobs ADD COLUMN include_paths TEXT;
ALTER TABLE crawl_jobs ADD COLUMN exclude_paths TEXT;
ALTER TABLE crawl_jobs ADD COLUMN sitemap TEXT;
ALTER TABLE crawl_jobs ADD COLUMN webhook TEXT;
ALTER TABLE crawl_jobs ADD COLUMN result_json TEXT;
ALTER TABLE crawl_jobs ADD COLUMN prompt TEXT;
ALTER TABLE crawl_jobs ADD COLUMN allow_subdomains INTEGER NOT NULL DEFAULT 0;

ALTER TABLE crawl_pages ADD COLUMN error TEXT;

ALTER TABLE api_keys ADD COLUMN credits_used INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY,
  api_key_id TEXT,
  endpoint TEXT NOT NULL,
  credits INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS usage_events_key ON usage_events (api_key_id, created_at);

CREATE TABLE IF NOT EXISTS monitors (
  id TEXT PRIMARY KEY,
  api_key_id TEXT,
  kind TEXT NOT NULL,
  url TEXT,
  query TEXT,
  cadence_minutes INTEGER NOT NULL,
  webhook TEXT,
  last_run_at TEXT,
  next_run_at TEXT NOT NULL,
  last_hash TEXT,
  created_at TEXT NOT NULL,
  paused INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS monitor_checks (
  id TEXT PRIMARY KEY,
  monitor_id TEXT NOT NULL,
  status TEXT NOT NULL,
  change_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS browser_sessions (
  id TEXT PRIMARY KEY,
  api_key_id TEXT,
  url TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
