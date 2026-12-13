import type { InteractRequest, ScrapeData } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { notFound } from "../errors";
import { scrapeUrl } from "./scrape";

export async function startInteract(env: AppEnv, input: InteractRequest, apiKeyId: string) {
  const data = await scrapeUrl(env, {
    url: input.url,
    actions: input.actions,
    strategy: input.strategy ?? input.scrapeOptions?.strategy ?? "browser",
    ...input.scrapeOptions,
    formats: input.scrapeOptions?.formats ?? ["markdown", "html", "metadata"],
  });
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO browser_sessions (id, api_key_id, url, status, created_at)
     VALUES (?, ?, ?, 'completed', datetime('now'))`,
  )
    .bind(id, apiKeyId, input.url)
    .run();
  await env.CACHE.put(`session:${id}`, JSON.stringify({ url: input.url, data }), { expirationTtl: 3600 });
  return { success: true as const, id, status: "completed" as const, data };
}

export async function executeInteract(
  env: AppEnv,
  sessionId: string,
  input: { url?: string; actions?: InteractRequest["actions"] },
  apiKeyId: string,
): Promise<{ success: true; data: ScrapeData }> {
  const session = await env.DB.prepare(
    `SELECT id, url FROM browser_sessions WHERE id = ? AND api_key_id = ?`,
  )
    .bind(sessionId, apiKeyId)
    .first<{ id: string; url: string }>();
  if (!session) throw notFound("interact session not found");
  const target = input.url ?? session.url;
  const data = await scrapeUrl(env, {
    url: target,
    actions: input.actions,
    strategy: "browser",
    formats: ["markdown", "html", "metadata"],
  });
  await env.CACHE.put(`session:${sessionId}`, JSON.stringify({ url: target, data }), {
    expirationTtl: 3600,
  });
  return { success: true, data };
}

export async function listInteract(env: AppEnv, apiKeyId: string) {
  const rows = await env.DB.prepare(
    `SELECT id, url, status, created_at FROM browser_sessions WHERE api_key_id = ? ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(apiKeyId)
    .all();
  return { success: true as const, data: rows.results ?? [] };
}

export async function deleteInteract(env: AppEnv, sessionId: string, apiKeyId: string) {
  const result = await env.DB.prepare(
    `DELETE FROM browser_sessions WHERE id = ? AND api_key_id = ?`,
  )
    .bind(sessionId, apiKeyId)
    .run();
  if (!result.meta.changes) throw notFound("interact session not found");
  await env.CACHE.delete(`session:${sessionId}`);
  return { success: true as const };
}
