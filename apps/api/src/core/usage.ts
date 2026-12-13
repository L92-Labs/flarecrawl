import type { AppEnv } from "../config";
import { HTTPError, paymentRequired, rateLimited, serviceUnavailable } from "../errors";

export const PLAN_CREDITS = 1_000_000;
export const RATE_LIMIT_PER_MINUTE = 60;
export const OCR_CREDITS_PER_PAGE = 5;

export async function recordUsage(
  env: AppEnv,
  apiKeyId: string | undefined,
  endpoint: string,
  credits = 1,
): Promise<void> {
  if (!apiKeyId) return;
  await env.DB.prepare(
    `INSERT INTO usage_events (id, api_key_id, endpoint, credits, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))`,
  )
    .bind(crypto.randomUUID(), apiKeyId, endpoint, credits)
    .run();
  await env.DB.prepare(
    `UPDATE api_keys SET credits_used = COALESCE(credits_used, 0) + ? WHERE id = ?`,
  )
    .bind(credits, apiKeyId)
    .run();
}

export async function assertCredits(
  env: AppEnv,
  apiKeyId: string,
  cost = 1,
): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT COALESCE(credits_used, 0) AS used FROM api_keys WHERE id = ?`,
  )
    .bind(apiKeyId)
    .first<{ used: number }>();
  const used = row?.used ?? 0;
  if (used + cost > PLAN_CREDITS) {
    throw paymentRequired("credit limit exceeded", {
      used,
      cost,
      planCredits: PLAN_CREDITS,
    });
  }
}

/** Sliding 60s window in KV. Fails closed if CACHE errors. */
export async function assertRateLimit(env: AppEnv, apiKeyId: string): Promise<void> {
  const bucket = Math.floor(Date.now() / 60_000);
  const key = `rl:${apiKeyId}:${bucket}`;
  try {
    const raw = await env.CACHE.get(key);
    const count = raw ? Number(raw) : 0;
    if (Number.isFinite(count) && count >= RATE_LIMIT_PER_MINUTE) {
      throw rateLimited("rate limit exceeded", {
        limit: RATE_LIMIT_PER_MINUTE,
        windowSeconds: 60,
      });
    }
    await env.CACHE.put(key, String(count + 1), { expirationTtl: 120 });
  } catch (error) {
    if (error instanceof HTTPError) throw error;
    throw serviceUnavailable("rate limiter unavailable");
  }
}

export async function creditUsage(env: AppEnv, apiKeyId: string) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(credits_used, 0) AS used FROM api_keys WHERE id = ?`,
  )
    .bind(apiKeyId)
    .first<{ used: number }>();
  return {
    success: true as const,
    data: {
      remainingCredits: Math.max(0, PLAN_CREDITS - (row?.used ?? 0)),
      planCredits: PLAN_CREDITS,
      billingPeriodStart: null,
      billingPeriodEnd: null,
    },
  };
}

export async function tokenUsage(env: AppEnv, apiKeyId: string) {
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(credits), 0) AS used FROM usage_events
     WHERE api_key_id = ? AND endpoint IN ('extract', 'agent', 'json', 'ocr')`,
  )
    .bind(apiKeyId)
    .first<{ used: number }>();
  return {
    success: true as const,
    data: { remainingTokens: Math.max(0, PLAN_CREDITS - (row?.used ?? 0)), planTokens: PLAN_CREDITS },
  };
}

export async function historicalUsage(env: AppEnv, apiKeyId: string) {
  const rows = await env.DB.prepare(
    `SELECT substr(created_at, 1, 10) AS day, SUM(credits) AS credits
     FROM usage_events WHERE api_key_id = ? GROUP BY day ORDER BY day DESC LIMIT 90`,
  )
    .bind(apiKeyId)
    .all<{ day: string; credits: number }>();
  return {
    success: true as const,
    periods: (rows.results ?? []).map((row) => ({
      startDate: row.day,
      endDate: row.day,
      creditsUsed: row.credits,
    })),
  };
}

export async function queueStatus(env: AppEnv, apiKeyId: string) {
  const row = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN status = 'scraping' THEN 1 ELSE 0 END) AS active,
       SUM(CASE WHEN status = 'scraping' THEN queued ELSE 0 END) AS queued
     FROM crawl_jobs WHERE api_key_id = ?`,
  )
    .bind(apiKeyId)
    .first<{ active: number; queued: number }>();
  return {
    success: true as const,
    jobsInQueue: row?.queued ?? 0,
    activeJobsInQueue: row?.active ?? 0,
    maxConcurrency: 4,
  };
}

export async function recentActivity(env: AppEnv, apiKeyId: string) {
  const jobs = await env.DB.prepare(
    `SELECT id, kind, status, seed_url, created_at FROM crawl_jobs
     WHERE api_key_id = ? ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(apiKeyId)
    .all<{ id: string; kind: string; status: string; seed_url: string; created_at: string }>();
  return {
    success: true as const,
    data: (jobs.results ?? []).map((job) => ({
      id: job.id,
      endpoint: job.kind,
      status: job.status,
      url: job.seed_url,
      createdAt: job.created_at,
    })),
  };
}
