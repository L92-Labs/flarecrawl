import type { AgentRequest } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { extractStructured } from "./ai";
import { scrapeUrl } from "./scrape";
import { searchWeb } from "./search";
import { recordUsage } from "./usage";
import { emitWebhook, normalizeWebhook } from "./webhook";
import type { CrawlQueueMessage } from "./types";
import { assertPublicHttpUrl } from "../url-policy";

export async function startAgent(
  env: AppEnv,
  input: AgentRequest,
  apiKeyId: string,
): Promise<{ id: string; url: string }> {
  const id = crypto.randomUUID();
  for (const url of input.urls ?? []) assertPublicHttpUrl(url);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    `INSERT INTO crawl_jobs (
       id, seed_url, status, limit_n, max_depth, allow_external, ignore_query,
       strategy, formats, created_at, expires_at, api_key_id, queued, completed, total,
       kind, prompt, result_json, webhook
     ) VALUES (?, ?, 'scraping', 1, 0, 0, 0, ?, '[]', datetime('now'), ?, ?, 1, 0, 1, 'agent', ?, ?, ?)`,
  )
    .bind(
      id,
      input.urls?.[0] ?? "search://agent",
      input.strategy ?? "auto",
      expiresAt,
      apiKeyId,
      input.prompt,
      JSON.stringify(input),
      normalizeWebhook(input.webhook) ? JSON.stringify(normalizeWebhook(input.webhook)) : null,
    )
    .run();
  await env.CRAWL_QUEUE.send({ kind: "agent", jobId: id });
  return { id, url: `/v2/agent/${id}` };
}

export async function getAgentStatus(env: AppEnv, id: string, apiKeyId: string) {
  const job = await env.DB.prepare(
    `SELECT id, status, result_json, error, expires_at FROM crawl_jobs WHERE id = ? AND api_key_id = ? AND kind = 'agent'`,
  )
    .bind(id, apiKeyId)
    .first<{ id: string; status: string; result_json: string | null; error: string | null; expires_at: string }>();
  if (!job) return null;
  return {
    success: true as const,
    status: job.status === "scraping" ? "processing" : job.status,
    data: job.status === "completed" && job.result_json ? JSON.parse(job.result_json) : null,
    error: job.error ?? undefined,
    expiresAt: job.expires_at,
  };
}

export async function cancelAgent(env: AppEnv, id: string, apiKeyId: string): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE crawl_jobs SET status = 'cancelled' WHERE id = ? AND api_key_id = ? AND kind = 'agent' AND status = 'scraping'`,
  )
    .bind(id, apiKeyId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function processAgent(message: CrawlQueueMessage, env: AppEnv): Promise<void> {
  const job = await env.DB.prepare(
    `SELECT id, api_key_id, result_json, status FROM crawl_jobs WHERE id = ?`,
  )
    .bind(message.jobId)
    .first<{ id: string; api_key_id: string; result_json: string; status: string }>();
  if (!job || job.status !== "scraping") return;
  const input = JSON.parse(job.result_json) as AgentRequest;
  try {
    let urls = [...(input.urls ?? [])];
    if (!urls.length) {
      const found = await searchWeb(env, { query: input.prompt, limit: 5 });
      urls = found.data.web.map((hit) => hit.url);
    }
    if (!urls.length) {
      throw new Error("agent found no URLs to research");
    }
    const notes: string[] = [];
    for (const url of urls.slice(0, 8)) {
      try {
        const page = await scrapeUrl(env, {
          url,
          formats: ["markdown", "metadata"],
          strategy: input.strategy,
        });
        notes.push(`# ${url}\n${page.markdown ?? ""}`);
      } catch (error) {
        notes.push(
          `# ${url}\n(failed: ${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }
    const data = await extractStructured(
      env,
      notes.join("\n\n"),
      input.prompt,
      input.schema,
      "You are a research agent. Synthesize sources into a structured answer.",
    );
    await env.DB.prepare(
      `UPDATE crawl_jobs SET status = 'completed', queued = 0, completed = 1, result_json = ? WHERE id = ?`,
    )
      .bind(JSON.stringify({ answer: data, sources: urls }), job.id)
      .run();
    await recordUsage(env, job.api_key_id, "agent", urls.length);
    const hookRow = await env.DB.prepare(`SELECT webhook FROM crawl_jobs WHERE id = ?`)
      .bind(job.id)
      .first<{ webhook: string | null }>();
    await emitWebhook(
      hookRow?.webhook ? JSON.parse(hookRow.webhook) : null,
      "agent.completed",
      { id: job.id },
    );
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    await env.DB.prepare(
      `UPDATE crawl_jobs SET status = 'failed', queued = 0, error = ? WHERE id = ?`,
    )
      .bind(messageText.slice(0, 2000), job.id)
      .run();
    const hookRow = await env.DB.prepare(`SELECT webhook FROM crawl_jobs WHERE id = ?`)
      .bind(job.id)
      .first<{ webhook: string | null }>();
    await emitWebhook(
      hookRow?.webhook ? JSON.parse(hookRow.webhook) : null,
      "agent.failed",
      { id: job.id, error: messageText },
    );
  }
}
