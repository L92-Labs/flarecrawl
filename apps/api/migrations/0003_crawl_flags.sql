-- Extra crawl flags to match Firecrawl v2 (child-path default, full-URL regex).
ALTER TABLE crawl_jobs ADD COLUMN crawl_entire_domain INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crawl_jobs ADD COLUMN regex_on_full_url INTEGER NOT NULL DEFAULT 0;
