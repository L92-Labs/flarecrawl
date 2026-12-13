-- Per-job crawl knobs (delay, concurrency hint, robots override).
ALTER TABLE crawl_jobs ADD COLUMN options TEXT;
