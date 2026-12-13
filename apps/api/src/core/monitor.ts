import type { MonitorCreateRequest } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { notFound } from "../errors";
import { scrapeUrl } from "./scrape";
import { searchWeb } from "./search";
import { emitWebhook, normalizeWebhook } from "./webhook";
import { simpleDiff } from "../html";
import { assertPublicHttpUrl } from "../url-policy";

const CADENCE: Record<string, number> = { hourly: 60, daily: 1440, weekly: 10080 };

export async function createMonitor(env: AppEnv, input: MonitorCreateRequest, apiKeyId: string) {
  if (input.url) assertPublicHttpUrl(input.url);
  const id = crypto.randomUUID();
  const minutes = input.intervalMinutes ?? CADENCE[input.cadence ?? "daily"] ?? 1440;
  const next = new Date(Date.now() + minutes * 60_000).toISOString();
  await env.DB.prepare(
    `INSERT INTO monitors (id, api_key_id, kind, url, query, cadence_minutes, webhook, next_run_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
  )
    .bind(
      id,
      apiKeyId,
      input.type ?? (input.query ? "search" : "page"),
      input.url ?? null,
      input.query ?? null,
      minutes,
      normalizeWebhook(input.webhook) ? JSON.stringify(normalizeWebhook(input.webhook)) : null,
      next,
    )
    .run();
  return { success: true as const, id };
}

export async function listMonitors(env: AppEnv, apiKeyId: string) {
  const rows = await env.DB.prepare(
    `SELECT id, kind, url, query, cadence_minutes, next_run_at, last_run_at, paused, created_at
     FROM monitors WHERE api_key_id = ? ORDER BY created_at DESC`,
  )
    .bind(apiKeyId)
    .all();
  return { success: true as const, data: rows.results ?? [] };
}

export async function getMonitor(env: AppEnv, id: string, apiKeyId: string) {
  const row = await env.DB.prepare(`SELECT * FROM monitors WHERE id = ? AND api_key_id = ?`)
    .bind(id, apiKeyId)
    .first();
  if (!row) throw notFound("monitor not found");
  return { success: true as const, data: row };
}

export async function deleteMonitor(env: AppEnv, id: string, apiKeyId: string) {
  const result = await env.DB.prepare(
    `DELETE FROM monitors WHERE id = ? AND api_key_id = ?`,
  )
    .bind(id, apiKeyId)
    .run();
  if (!result.meta.changes) throw notFound("monitor not found");
  return { success: true as const };
}

export async function runMonitor(env: AppEnv, id: string, apiKeyId?: string) {
  const monitor = await env.DB.prepare(
    `SELECT * FROM monitors WHERE id = ? ${apiKeyId ? "AND api_key_id = ?" : ""}`,
  )
    .bind(...(apiKeyId ? [id, apiKeyId] : [id]))
    .first<{
      id: string;
      kind: string;
      url: string | null;
      query: string | null;
      last_hash: string | null;
      webhook: string | null;
      cadence_minutes: number;
      api_key_id: string;
    }>();
  if (!monitor) throw notFound("monitor not found");
  let markdown = "";
  if (monitor.kind === "search" && monitor.query) {
    const results = await searchWeb(env, { query: monitor.query, limit: 5 });
    markdown = results.data.web.map((hit) => `${hit.title}\n${hit.url}`).join("\n");
  } else if (monitor.url) {
    const page = await scrapeUrl(env, { url: monitor.url, formats: ["markdown"], strategy: "fetch" });
    markdown = page.markdown ?? "";
  }
  const change = await simpleDiff(monitor.last_hash ?? "", markdown);
  const checkId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO monitor_checks (id, monitor_id, status, change_json, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))`,
  )
    .bind(checkId, monitor.id, change.changeStatus, JSON.stringify(change))
    .run();
  const next = new Date(Date.now() + monitor.cadence_minutes * 60_000).toISOString();
  await env.DB.prepare(
    `UPDATE monitors SET last_run_at = datetime('now'), next_run_at = ?, last_hash = ? WHERE id = ?`,
  )
    .bind(next, markdown, monitor.id)
    .run();
  if (change.changeStatus === "changed" && monitor.webhook) {
    await emitWebhook(JSON.parse(monitor.webhook), "monitor.check.completed", {
      id: monitor.id,
      checkId,
      change,
    });
  }
  return { success: true as const, id: checkId, change };
}

export async function listChecks(env: AppEnv, monitorId: string, apiKeyId: string) {
  const monitor = await env.DB.prepare(`SELECT id FROM monitors WHERE id = ? AND api_key_id = ?`)
    .bind(monitorId, apiKeyId)
    .first();
  if (!monitor) throw notFound("monitor not found");
  const rows = await env.DB.prepare(
    `SELECT id, status, change_json, created_at FROM monitor_checks WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(monitorId)
    .all();
  return { success: true as const, data: rows.results ?? [] };
}

export async function runDueMonitors(env: AppEnv): Promise<void> {
  const due = await env.DB.prepare(
    `SELECT id FROM monitors WHERE paused = 0 AND next_run_at <= datetime('now') LIMIT 10`,
  ).all<{ id: string }>();
  for (const row of due.results ?? []) {
    try {
      await runMonitor(env, row.id);
    } catch {
      // keep the scheduler alive
    }
  }
}
