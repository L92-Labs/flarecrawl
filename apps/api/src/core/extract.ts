import type { ExtractRequest } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { extractStructured } from "./ai";
import { scrapeUrl } from "./scrape";
import { searchWeb } from "./search";
import { normalizeWebhook, emitWebhook } from "./webhook";
import { recordUsage } from "./usage";
import type { CrawlQueueMessage } from "./types";
import { assertPublicHttpUrl } from "../url-policy";

export async function startExtract(
  env: AppEnv,
  input: ExtractRequest,
  apiKeyId: string,
): Promise<{ id: string; url: string }> {
  const id = crypto.randomUUID();
  const urls = input.urls ?? [];
  for (const url of urls) assertPublicHttpUrl(url);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    `INSERT INTO crawl_jobs (
       id, seed_url, status, limit_n, max_depth, allow_external, ignore_query,
       strategy, formats, created_at, expires_at, api_key_id, queued, completed, total,
       kind, prompt, result_json, webhook
     ) VALUES (?, ?, 'scraping', ?, 0, ?, 0, ?, '[]', datetime('now'), ?, ?, 1, 0, 1, 'extract', ?, ?, ?)`,
  )
    .bind(
      id,
      urls[0] ?? "search://extract",
      Math.max(urls.length, 1),
      input.allowExternalLinks ? 1 : 0,
      input.strategy ?? "auto",
      expiresAt,
      apiKeyId,
      input.prompt ?? null,
      JSON.stringify(input),
      normalizeWebhook(input.webhook) ? JSON.stringify(normalizeWebhook(input.webhook)) : null,
    )
    .run();
  await env.CRAWL_QUEUE.send({ kind: "extract", jobId: id });
  return { id, url: `/v2/extract/${id}` };
}

export async function getExtractStatus(env: AppEnv, id: string, apiKeyId: string) {
  const job = await env.DB.prepare(
    `SELECT id, status, result_json, error, created_at, expires_at FROM crawl_jobs WHERE id = ? AND api_key_id = ? AND kind = 'extract'`,
  )
    .bind(id, apiKeyId)
    .first<{
      id: string;
      status: string;
      result_json: string | null;
      error: string | null;
      expires_at: string;
    }>();
  if (!job) return null;
  return {
    success: true as const,
    status: job.status === "scraping" ? "processing" : job.status,
    data: job.result_json && job.status !== "scraping" ? JSON.parse(job.result_json) : null,
    error: job.error ?? undefined,
    expiresAt: job.expires_at,
  };
}

export async function processExtract(message: CrawlQueueMessage, env: AppEnv): Promise<void> {
  const job = await env.DB.prepare(
    `SELECT id, api_key_id, result_json, status FROM crawl_jobs WHERE id = ?`,
  )
    .bind(message.jobId)
    .first<{ id: string; api_key_id: string; result_json: string; status: string }>();
  if (!job || job.status !== "scraping") return;
  const input = JSON.parse(job.result_json) as ExtractRequest;
  try {
    let urls = [...(input.urls ?? [])];
    if (input.enableWebSearch && input.prompt) {
      const found = await searchWeb(env, { query: input.prompt, limit: 5 });
      urls.push(...found.data.web.map((hit) => hit.url));
    }
    urls = [...new Set(urls)].slice(0, 20);
    if (!urls.length) {
      throw new Error("extract found no URLs to scrape");
    }
    const pages: Array<{ url: string; markdown: string | null | undefined }> = [];
    for (const url of urls) {
      try {
        const page = await scrapeUrl(env, {
          url,
          formats: ["markdown", "metadata"],
          strategy: input.strategy,
        });
        pages.push({ url, markdown: page.markdown });
      } catch (error) {
        pages.push({
          url,
          markdown: `(failed: ${error instanceof Error ? error.message : String(error)})`,
        });
      }
    }
    const combined = pages.map((p) => `# ${p.url}\n${p.markdown ?? ""}`).join("\n\n");
    const data = await extractStructured(
      env,
      combined,
      input.prompt,
      input.schema,
      input.systemPrompt,
    );
    await env.DB.prepare(
      `UPDATE crawl_jobs SET status = 'completed', queued = 0, completed = 1, result_json = ? WHERE id = ?`,
    )
      .bind(JSON.stringify(data), job.id)
      .run();
    await recordUsage(env, job.api_key_id, "extract", pages.length);
    const hook = await loadWebhook(env, job.id);
    await emitWebhook(hook, "extract.completed", { id: job.id, data });
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    await env.DB.prepare(
      `UPDATE crawl_jobs SET status = 'failed', queued = 0, error = ? WHERE id = ?`,
    )
      .bind(messageText.slice(0, 2000), job.id)
      .run();
    const hook = await loadWebhook(env, job.id);
    await emitWebhook(hook, "extract.failed", { id: job.id, error: messageText });
  }
}

async function loadWebhook(env: AppEnv, jobId: string) {
  const row = await env.DB.prepare(`SELECT webhook FROM crawl_jobs WHERE id = ?`)
    .bind(jobId)
    .first<{ webhook: string | null }>();
  return row?.webhook ? (JSON.parse(row.webhook) as { url: string }) : null;
}
