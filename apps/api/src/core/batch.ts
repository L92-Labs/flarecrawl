import {
  DEFAULT_FORMATS,
  formatNames,
  type BatchScrapeRequest,
} from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { normalizeWebhook } from "./webhook";
import { assertPublicHttpUrl } from "../url-policy";

export async function startBatchScrape(
  env: AppEnv,
  input: BatchScrapeRequest,
  apiKeyId: string,
): Promise<{ id: string; url: string; invalidURLs?: string[] }> {
  const id = crypto.randomUUID();
  const formats = formatNames(input.formats);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const urls = input.urls;
  for (const url of urls) assertPublicHttpUrl(url);
  const webhook = normalizeWebhook(input.webhook);
  await env.DB.prepare(
    `INSERT INTO crawl_jobs (
       id, seed_url, status, limit_n, max_depth, allow_external, ignore_query,
       strategy, formats, created_at, expires_at, api_key_id, queued, completed, total,
       kind, webhook
     ) VALUES (?, ?, 'scraping', ?, 0, 0, 0, ?, ?, datetime('now'), ?, ?, ?, 0, ?, 'batch', ?)`,
  )
    .bind(
      id,
      urls[0],
      urls.length,
      input.strategy ?? "auto",
      JSON.stringify(formats.length ? formats : DEFAULT_FORMATS),
      expiresAt,
      apiKeyId,
      urls.length,
      urls.length,
      webhook ? JSON.stringify(webhook) : null,
    )
    .run();
  for (const url of urls) {
    await env.CRAWL_QUEUE.send({ kind: "batch", jobId: id, url, depth: 0 });
  }
  return { id, url: `/v2/batch/scrape/${id}` };
}
