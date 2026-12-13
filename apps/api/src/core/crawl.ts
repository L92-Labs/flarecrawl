import {
  DEFAULT_CRAWL_LIMIT,
  DEFAULT_FORMATS,
  formatNames,
  type CrawlRequest,
  type CrawlStatus,
  type CrawlStatusResponse,
  type FormatName,
  type ScrapeData,
  type Strategy,
} from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { notFound } from "../errors";
import { normalizeUrl, sameOrigin, assertPublicHttpUrl } from "../url-policy";
import { scrapeUrl } from "./scrape";
import { fetchSitemapUrls, pathAllowed } from "./sitemap";
import { emitWebhook, normalizeWebhook } from "./webhook";
import type { CrawlQueueMessage, NormalizedWebhook } from "./types";
import { recordUsage } from "./usage";

const JOB_TTL_MS = 24 * 60 * 60 * 1000;

type JobRow = {
  id: string;
  seed_url: string;
  status: CrawlStatus;
  limit_n: number;
  max_depth: number;
  allow_external: number;
  ignore_query: number;
  strategy: string;
  formats: string;
  error: string | null;
  created_at: string;
  expires_at: string;
  queued: number;
  completed: number;
  total: number;
  kind?: string;
  include_paths?: string | null;
  exclude_paths?: string | null;
  sitemap?: string | null;
  webhook?: string | null;
  allow_subdomains?: number;
  crawl_entire_domain?: number;
  regex_on_full_url?: number;
  options?: string | null;
  api_key_id?: string;
};

type PageRow = {
  url: string;
  status_code: number | null;
  markdown: string | null;
  html_key: string | null;
  links: string | null;
  metadata: string | null;
};

function parseFormats(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [...DEFAULT_FORMATS];
  } catch {
    return [...DEFAULT_FORMATS];
  }
}

function parseJobOptions(raw: string | null | undefined): {
  delayMs: number;
  maxConcurrency: number;
  ignoreRobotsTxt: boolean;
} {
  try {
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return {
      delayMs: typeof parsed.delay === "number" ? Math.min(60_000, Math.max(0, parsed.delay * 1000)) : 0,
      maxConcurrency:
        typeof parsed.maxConcurrency === "number"
          ? Math.min(20, Math.max(1, Math.floor(parsed.maxConcurrency)))
          : 4,
      ignoreRobotsTxt: Boolean(parsed.ignoreRobotsTxt),
    };
  } catch {
    return { delayMs: 0, maxConcurrency: 4, ignoreRobotsTxt: false };
  }
}

export async function startCrawl(
  env: AppEnv,
  input: CrawlRequest,
  apiKeyId: string,
): Promise<{ id: string; url: string }> {
  if (input.prompt && !input.includePaths?.length) {
    const derived = previewCrawlParams(input);
    input = { ...derived, ...input, includePaths: input.includePaths ?? derived.includePaths };
  }
  const id = crypto.randomUUID();
  const limit = input.limit ?? DEFAULT_CRAWL_LIMIT;
  const maxDepth = input.maxDiscoveryDepth ?? 1;
  const formats = formatNames(input.scrapeOptions?.formats);
  const strategy = input.strategy ?? input.scrapeOptions?.strategy ?? "auto";
  const expiresAt = new Date(Date.now() + JOB_TTL_MS).toISOString();
  assertPublicHttpUrl(input.url);
  const seed = normalizeUrl(input.url, input.ignoreQueryParameters ?? false);
  const webhook = normalizeWebhook(input.webhook);
  const sitemapMode = input.sitemap ?? "include";
  const options = JSON.stringify({
    delay: input.delay ?? 0,
    maxConcurrency: input.maxConcurrency ?? 4,
    ignoreRobotsTxt: Boolean(input.ignoreRobotsTxt),
  });

  const extra: string[] = [];
  if (sitemapMode !== "skip") {
    extra.push(...(await fetchSitemapUrls(seed)));
  }
  const seeds = sitemapMode === "only" ? (extra.length ? extra : [seed]) : [seed, ...extra];
  const uniqueSeeds = [...new Set(seeds)].filter((url) =>
    pathAllowed(url, input.includePaths, input.excludePaths, input.regexOnFullURL),
  );
  const queued = Math.min(uniqueSeeds.length, limit);
  const opts = parseJobOptions(options);
  const wave = Math.max(1, opts.maxConcurrency);

  await env.DB.prepare(
    `INSERT INTO crawl_jobs (
       id, seed_url, status, limit_n, max_depth, allow_external, ignore_query,
       strategy, formats, created_at, expires_at, api_key_id, queued, completed, total,
       kind, include_paths, exclude_paths, sitemap, webhook, allow_subdomains,
       crawl_entire_domain, regex_on_full_url, options
     ) VALUES (?, ?, 'scraping', ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, 0, ?, 'crawl', ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      seed,
      limit,
      maxDepth,
      input.allowExternalLinks ? 1 : 0,
      input.ignoreQueryParameters ? 1 : 0,
      strategy,
      JSON.stringify(formats.length ? formats : DEFAULT_FORMATS),
      expiresAt,
      apiKeyId,
      queued,
      queued,
      input.includePaths ? JSON.stringify(input.includePaths) : null,
      input.excludePaths ? JSON.stringify(input.excludePaths) : null,
      sitemapMode,
      webhook ? JSON.stringify(webhook) : null,
      input.allowSubdomains ? 1 : 0,
      input.crawlEntireDomain ? 1 : 0,
      input.regexOnFullURL ? 1 : 0,
      options,
    )
    .run();

  // Honor maxConcurrency lightly: send first wave immediately; rest staggered.
  const all = uniqueSeeds.slice(0, queued);
  for (let i = 0; i < all.length; i++) {
    const url = all[i]!;
    if (i < wave) {
      await env.CRAWL_QUEUE.send({ kind: "crawl", jobId: id, url, depth: 0 });
    } else {
      await env.CRAWL_QUEUE.send(
        { kind: "crawl", jobId: id, url, depth: 0 },
        { delaySeconds: Math.min(21600, Math.ceil(((i - wave + 1) * Math.max(opts.delayMs, 250)) / 1000)) },
      );
    }
  }
  return { id, url: `/v2/crawl/${id}` };
}

export async function getCrawlStatus(
  env: AppEnv,
  jobId: string,
  apiKeyId: string,
  pageOpts: { skip?: number; limit?: number } = {},
): Promise<CrawlStatusResponse> {
  const job = await env.DB.prepare(
    `SELECT id, seed_url, status, limit_n, max_depth, allow_external, ignore_query,
            strategy, formats, error, created_at, expires_at, queued, completed, total
     FROM crawl_jobs WHERE id = ? AND api_key_id = ?`,
  )
    .bind(jobId, apiKeyId)
    .first<JobRow>();
  if (!job) throw notFound("crawl job not found");

  const skip = Math.max(0, pageOpts.skip ?? 0);
  const limit = Math.min(100, Math.max(1, pageOpts.limit ?? 100));

  const countRow = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM crawl_pages WHERE job_id = ?`,
  )
    .bind(jobId)
    .first<{ n: number }>();
  const pageCount = countRow?.n ?? 0;

  const pages = await env.DB.prepare(
    `SELECT url, status_code, markdown, html_key, links, metadata
     FROM crawl_pages WHERE job_id = ? ORDER BY created_at ASC LIMIT ? OFFSET ?`,
  )
    .bind(jobId, limit, skip)
    .all<PageRow>();

  const data: ScrapeData[] = [];
  for (const page of pages.results ?? []) {
    let html: string | undefined;
    if (page.html_key) {
      const obj = await env.DATA.get(page.html_key);
      html = obj ? await obj.text() : undefined;
    }
    const metadata = page.metadata
      ? (JSON.parse(page.metadata) as ScrapeData["metadata"])
      : {
          title: null,
          description: null,
          sourceURL: page.url,
          statusCode: page.status_code ?? 0,
          contentType: null,
        };
    data.push({
      markdown: page.markdown ?? undefined,
      html,
      links: page.links ? (JSON.parse(page.links) as string[]) : undefined,
      metadata,
    });
  }

  const nextSkip = skip + limit;
  const next =
    nextSkip < pageCount
      ? `/v2/crawl/${jobId}?skip=${nextSkip}&limit=${limit}`
      : null;

  return {
    success: true,
    status: job.status,
    total: job.total,
    completed: job.completed,
    creditsUsed: job.completed,
    expiresAt: job.expires_at,
    data,
    next,
    error: job.error ?? undefined,
  };
}

export async function getJobErrors(env: AppEnv, jobId: string, apiKeyId: string) {
  const job = await env.DB.prepare(`SELECT id FROM crawl_jobs WHERE id = ? AND api_key_id = ?`)
    .bind(jobId, apiKeyId)
    .first();
  if (!job) throw notFound("job not found");
  const pages = await env.DB.prepare(
    `SELECT url, metadata, error FROM crawl_pages WHERE job_id = ? AND (error IS NOT NULL OR status_code = 0)`,
  )
    .bind(jobId)
    .all<{ url: string; metadata: string | null; error: string | null }>();
  const errors = (pages.results ?? []).map((page) => ({
    url: page.url,
    error: page.error ?? (page.metadata ? (JSON.parse(page.metadata) as { error?: string }).error : "unknown"),
  }));
  const robotsBlocked = errors
    .filter((e) => String(e.error ?? "").startsWith("robots:"))
    .map((e) => e.url);
  return { success: true as const, errors, robotsBlocked };
}

export async function listActiveCrawls(env: AppEnv, apiKeyId: string) {
  const rows = await env.DB.prepare(
    `SELECT id, seed_url, status, completed, total, created_at FROM crawl_jobs
     WHERE api_key_id = ? AND status = 'scraping' AND kind IN ('crawl', 'batch')
     ORDER BY created_at DESC`,
  )
    .bind(apiKeyId)
    .all();
  return { success: true as const, crawls: rows.results ?? [] };
}

export function previewCrawlParams(input: { url: string; prompt?: string }): CrawlRequest {
  const prompt = (input.prompt ?? "").toLowerCase();
  const includePaths: string[] = [];
  if (prompt.includes("blog")) includePaths.push("/blog");
  if (prompt.includes("doc")) includePaths.push("/docs", "/documentation");
  return {
    url: input.url,
    limit: 50,
    maxDiscoveryDepth: 2,
    sitemap: "include",
    includePaths: includePaths.length ? includePaths : undefined,
    crawlEntireDomain: /entire|whole site|all pages/.test(prompt),
  };
}

export async function cancelCrawl(env: AppEnv, jobId: string, apiKeyId: string): Promise<void> {
  const job = await env.DB.prepare(`SELECT id, status FROM crawl_jobs WHERE id = ? AND api_key_id = ?`)
    .bind(jobId, apiKeyId)
    .first<{ id: string; status: string }>();
  if (!job) throw notFound("crawl job not found");
  await env.DB.prepare(
    `UPDATE crawl_jobs SET status = 'cancelled' WHERE id = ? AND api_key_id = ? AND status = 'scraping'`,
  )
    .bind(jobId, apiKeyId)
    .run();
}

import { processAgent } from "./agent";
import { processExtract } from "./extract";
import { robotsAllowed, sleep } from "./robots";

export async function handleCrawlBatch(
  messages: CrawlQueueMessage[],
  env: AppEnv,
): Promise<void> {
  for (const message of messages) {
    if (message.kind === "extract") {
      await processExtract(message, env);
    } else if (message.kind === "agent") {
      await processAgent(message, env);
    } else {
      await processCrawlMessage(message, env);
    }
  }
}

async function processCrawlMessage(
  message: CrawlQueueMessage,
  env: AppEnv,
): Promise<void> {
  if (!message.url) return;
  const job = await env.DB.prepare(
    `SELECT id, seed_url, status, limit_n, max_depth, allow_external, ignore_query,
            strategy, formats, error, created_at, expires_at, queued, completed, total,
            include_paths, exclude_paths, allow_subdomains, crawl_entire_domain, regex_on_full_url,
            options, api_key_id, kind
     FROM crawl_jobs WHERE id = ?`,
  )
    .bind(message.jobId)
    .first<JobRow>();
  if (!job || job.status !== "scraping") return;

  const ignoreQuery = job.ignore_query === 1;
  const depth = message.depth ?? 0;
  const url = normalizeUrl(message.url, ignoreQuery);
  const jobOpts = parseJobOptions(job.options);

  const existing = await env.DB.prepare(
    `SELECT url FROM crawl_pages WHERE job_id = ? AND url = ?`,
  )
    .bind(job.id, url)
    .first();

  if (existing) {
    await bumpQueued(env, job.id, -1);
    await maybeComplete(env, job.id);
    return;
  }

  if (job.completed >= job.limit_n) {
    await bumpQueued(env, job.id, -1);
    await maybeComplete(env, job.id);
    return;
  }

  const robots = jobOpts.ignoreRobotsTxt
    ? { allowed: true, crawlDelayMs: jobOpts.delayMs || 0 }
    : await robotsAllowed(url);
  if (!robots.allowed) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO crawl_pages
         (id, job_id, url, status_code, markdown, html_key, links, metadata, created_at, error)
       VALUES (?, ?, ?, 0, NULL, NULL, NULL, ?, datetime('now'), ?)`,
    )
      .bind(
        crypto.randomUUID(),
        job.id,
        url,
        JSON.stringify({
          title: null,
          description: null,
          sourceURL: url,
          statusCode: 0,
          contentType: null,
          error: "robots:disallowed",
        }),
        "robots:disallowed",
      )
      .run();
    await bumpQueued(env, job.id, -1);
    await maybeComplete(env, job.id);
    return;
  }

  const formats = parseFormats(job.formats);
  let page: ScrapeData;
  try {
    page = await scrapeUrl(env, {
      url,
      formats: formats as FormatName[],
      strategy: job.strategy as Strategy,
    });
  } catch (error) {
    const code =
      error instanceof Error && error.message.startsWith("robots:")
        ? "robots:disallowed"
        : "scrape_failed";
    await env.DB.prepare(
      `INSERT OR IGNORE INTO crawl_pages
         (id, job_id, url, status_code, markdown, html_key, links, metadata, created_at)
       VALUES (?, ?, ?, 0, NULL, NULL, NULL, ?, datetime('now'))`,
    )
      .bind(
        crypto.randomUUID(),
        job.id,
        url,
        JSON.stringify({
          title: null,
          description: null,
          sourceURL: url,
          statusCode: 0,
          contentType: null,
          error: code,
        }),
      )
      .run();
    await bumpQueued(env, job.id, -1);
    await maybeComplete(env, job.id);
    await sleep(Math.max(robots.crawlDelayMs, jobOpts.delayMs));
    return;
  }

  const htmlKey = page.html || page.rawHtml
    ? `crawls/${job.id}/${await hashPath(url)}.html`
    : null;
  if (htmlKey && (page.html || page.rawHtml)) {
    await env.DATA.put(htmlKey, page.html ?? page.rawHtml ?? "");
  }

  await env.DB.prepare(
    `INSERT OR IGNORE INTO crawl_pages
       (id, job_id, url, status_code, markdown, html_key, links, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
  )
    .bind(
      crypto.randomUUID(),
      job.id,
      url,
      page.metadata.statusCode,
      page.markdown ?? null,
      htmlKey,
      page.links ? JSON.stringify(page.links) : null,
      JSON.stringify(page.metadata),
    )
    .run();

  await bumpQueued(env, job.id, -1);
  await bumpCompleted(env, job.id, 1);
  if (job.api_key_id) {
    await recordUsage(env, job.api_key_id, job.kind === "batch" ? "batch" : "crawl", 1);
  }

  const refreshed = await env.DB.prepare(
    `SELECT completed, limit_n, queued, status, max_depth, allow_external, ignore_query, seed_url
     FROM crawl_jobs WHERE id = ?`,
  )
    .bind(job.id)
    .first<JobRow>();
  if (!refreshed || refreshed.status !== "scraping") return;

  const room = refreshed.limit_n - refreshed.completed - refreshed.queued;
  if (room > 0 && depth < job.max_depth && page.links?.length) {
    const next = await selectNewLinks(
      env,
      job.id,
      page.links,
      job.seed_url,
      job.allow_external === 1,
      job.allow_subdomains === 1,
      ignoreQuery,
      room,
      parseJsonArray(job.include_paths),
      parseJsonArray(job.exclude_paths),
      job.crawl_entire_domain === 1,
      job.regex_on_full_url === 1,
    );
    for (const link of next) {
      await env.DB.prepare(
        `UPDATE crawl_jobs SET queued = queued + 1, total = total + 1 WHERE id = ?`,
      )
        .bind(job.id)
        .run();
      await env.CRAWL_QUEUE.send({
        jobId: job.id,
        url: link,
        depth: depth + 1,
      });
    }
  }

  await maybeComplete(env, job.id);
  await sleep(Math.max(robots.crawlDelayMs, jobOpts.delayMs));
}

async function selectNewLinks(
  env: AppEnv,
  jobId: string,
  links: string[],
  seedUrl: string,
  allowExternal: boolean,
  allowSubdomains: boolean,
  ignoreQuery: boolean,
  room: number,
  includePaths?: string[],
  excludePaths?: string[],
  crawlEntireDomain = false,
  regexOnFullURL = false,
): Promise<string[]> {
  const out: string[] = [];
  for (const raw of links) {
    if (out.length >= room) break;
    let normalized: string;
    try {
      normalized = normalizeUrl(raw, ignoreQuery);
    } catch {
      continue;
    }
    if (!allowExternal && !sameOrigin(seedUrl, normalized, allowSubdomains)) continue;
    if (!crawlEntireDomain && !isChildPath(seedUrl, normalized)) continue;
    if (!pathAllowed(normalized, includePaths, excludePaths, regexOnFullURL)) continue;
    const seen = await env.DB.prepare(
      `SELECT url FROM crawl_pages WHERE job_id = ? AND url = ?`,
    )
      .bind(jobId, normalized)
      .first();
    if (seen) continue;
    if (out.includes(normalized)) continue;
    out.push(normalized);
  }
  return out;
}

function isChildPath(seed: string, candidate: string): boolean {
  try {
    const a = new URL(seed);
    const b = new URL(candidate);
    const seedPath = a.pathname.endsWith("/") ? a.pathname : `${a.pathname}/`;
    return b.pathname === a.pathname || b.pathname.startsWith(seedPath) || a.pathname === "/";
  } catch {
    return false;
  }
}

function parseJsonArray(raw?: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : undefined;
  } catch {
    return undefined;
  }
}

async function bumpQueued(env: AppEnv, jobId: string, delta: number): Promise<void> {
  await env.DB.prepare(
    `UPDATE crawl_jobs SET queued = MAX(queued + ?, 0) WHERE id = ?`,
  )
    .bind(delta, jobId)
    .run();
}

async function bumpCompleted(env: AppEnv, jobId: string, delta: number): Promise<void> {
  await env.DB.prepare(`UPDATE crawl_jobs SET completed = completed + ? WHERE id = ?`)
    .bind(delta, jobId)
    .run();
}

async function maybeComplete(env: AppEnv, jobId: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE crawl_jobs
     SET status = 'completed'
     WHERE id = ? AND status = 'scraping' AND queued = 0`,
  )
    .bind(jobId)
    .run();
  const job = await env.DB.prepare(
    `SELECT status, webhook, kind FROM crawl_jobs WHERE id = ?`,
  )
    .bind(jobId)
    .first<{ status: string; webhook: string | null; kind: string }>();
  if (job?.status === "completed" && job.webhook) {
    const hook = JSON.parse(job.webhook) as NormalizedWebhook;
    await emitWebhook(hook, `${job.kind === "batch" ? "batch_scrape" : "crawl"}.completed`, { id: jobId });
  }
}

async function hashPath(url: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
