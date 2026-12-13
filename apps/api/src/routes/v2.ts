import { Hono } from "hono";
import {
  agentRequestSchema,
  batchScrapeRequestSchema,
  crawlParamsPreviewSchema,
  crawlRequestSchema,
  extractRequestSchema,
  formatNames,
  interactRequestSchema,
  mapRequestSchema,
  monitorCreateSchema,
  parseRequestSchema,
  scrapeRequestSchema,
  searchRequestSchema,
  type InteractRequest,
} from "@flarecrawl/shared";
import { startAgent, getAgentStatus, cancelAgent } from "../core/agent";
import { authenticateApiKey } from "../core/auth";
import { startBatchScrape } from "../core/batch";
import {
  cancelCrawl,
  getCrawlStatus,
  getJobErrors,
  listActiveCrawls,
  previewCrawlParams,
  startCrawl,
} from "../core/crawl";
import { getExtractStatus, startExtract } from "../core/extract";
import {
  deleteInteract,
  executeInteract,
  listInteract,
  startInteract,
} from "../core/interact";
import { mapSite } from "../core/map";
import {
  createMonitor,
  deleteMonitor,
  getMonitor,
  listChecks,
  listMonitors,
  runMonitor,
} from "../core/monitor";
import { parseDocument } from "../core/parse";
import { scrapeUrl } from "../core/scrape";
import { searchWeb } from "../core/search";
import { recordUsage, creditUsage, historicalUsage, queueStatus, recentActivity, tokenUsage, assertCredits, assertRateLimit, OCR_CREDITS_PER_PAGE } from "../core/usage";
import { MEDIA_CREDITS } from "../core/scrape";
import { badRequest, notFound } from "../errors";
import { logger } from "../logger";
import type { AppContext } from "../middleware";
import { parserOcrOptions } from "../core/ocr";

export const v2 = new Hono<AppContext>();

v2.use("*", async (c, next) => {
  const key = await authenticateApiKey(c.env, c.req.header("authorization"));
  c.set("apiKeyId", key.id);
  await assertRateLimit(c.env, key.id);
  await next();
});

v2.post("/scrape", async (c) => {
  const parsed = scrapeRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid scrape request", parsed.error.flatten());
  const { wantsOcr, maxPages } = parserOcrOptions(parsed.data.parsers);
  const names = formatNames(parsed.data.formats);
  const wantsMedia = names.includes("audio") || names.includes("video");
  const cost =
    (wantsOcr ? OCR_CREDITS_PER_PAGE * maxPages : 1) + (wantsMedia ? MEDIA_CREDITS : 0);
  await assertCredits(c.env, c.get("apiKeyId"), cost);
  logger.info(c, "scrape", { url: parsed.data.url, strategy: parsed.data.strategy ?? "auto" });
  const data = await scrapeUrl(c.env, parsed.data);
  const usedOcr = data.warning?.includes("OCR") ?? false;
  const usedMedia = Boolean(data.audio || data.video);
  let charged = usedOcr ? OCR_CREDITS_PER_PAGE * maxPages : 1;
  if (usedMedia) charged += MEDIA_CREDITS;
  await recordUsage(
    c.env,
    c.get("apiKeyId"),
    usedOcr ? "ocr" : usedMedia ? "media" : "scrape",
    charged,
  );
  return c.json({ success: true, data });
});

v2.post("/crawl", async (c) => {
  const parsed = crawlRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid crawl request", parsed.error.flatten());
  const estimate = Math.max(1, parsed.data.limit ?? 10);
  await assertCredits(c.env, c.get("apiKeyId"), estimate);
  const started = await startCrawl(c.env, parsed.data, c.get("apiKeyId"));
  logger.info(c, "crawl_start", { id: started.id, url: parsed.data.url });
  return c.json({ success: true, id: started.id, url: started.url });
});

v2.post("/crawl/params-preview", async (c) => {
  const parsed = crawlParamsPreviewSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid preview request", parsed.error.flatten());
  return c.json({ success: true, data: previewCrawlParams(parsed.data) });
});

v2.get("/crawl/active", async (c) => {
  return c.json(await listActiveCrawls(c.env, c.get("apiKeyId")));
});

v2.get("/crawl/:id", async (c) => {
  const skip = Number(c.req.query("skip") ?? 0);
  const limit = Number(c.req.query("limit") ?? 100);
  return c.json(
    await getCrawlStatus(c.env, c.req.param("id"), c.get("apiKeyId"), {
      skip: Number.isFinite(skip) ? skip : 0,
      limit: Number.isFinite(limit) ? limit : 100,
    }),
  );
});

v2.delete("/crawl/:id", async (c) => {
  await cancelCrawl(c.env, c.req.param("id"), c.get("apiKeyId"));
  return c.json({ success: true, status: "cancelled" });
});

v2.get("/crawl/:id/errors", async (c) => {
  return c.json(await getJobErrors(c.env, c.req.param("id"), c.get("apiKeyId")));
});

v2.post("/map", async (c) => {
  const parsed = mapRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid map request", parsed.error.flatten());
  await assertCredits(c.env, c.get("apiKeyId"), 1);
  const result = await mapSite(c.env, parsed.data);
  await recordUsage(c.env, c.get("apiKeyId"), "map", 1);
  return c.json(result);
});

v2.post("/batch/scrape", async (c) => {
  const parsed = batchScrapeRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid batch request", parsed.error.flatten());
  const estimate = Math.max(1, parsed.data.urls?.length ?? 1);
  await assertCredits(c.env, c.get("apiKeyId"), estimate);
  const started = await startBatchScrape(c.env, parsed.data, c.get("apiKeyId"));
  return c.json({ success: true, id: started.id, url: started.url, invalidURLs: started.invalidURLs });
});

v2.get("/batch/scrape/:id", async (c) => {
  const skip = Number(c.req.query("skip") ?? 0);
  const limit = Number(c.req.query("limit") ?? 100);
  return c.json(
    await getCrawlStatus(c.env, c.req.param("id"), c.get("apiKeyId"), {
      skip: Number.isFinite(skip) ? skip : 0,
      limit: Number.isFinite(limit) ? limit : 100,
    }),
  );
});

v2.delete("/batch/scrape/:id", async (c) => {
  await cancelCrawl(c.env, c.req.param("id"), c.get("apiKeyId"));
  return c.json({ success: true, status: "cancelled" });
});

v2.get("/batch/scrape/:id/errors", async (c) => {
  return c.json(await getJobErrors(c.env, c.req.param("id"), c.get("apiKeyId")));
});

v2.post("/extract", async (c) => {
  const parsed = extractRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid extract request", parsed.error.flatten());
  if (!parsed.data.urls?.length && !parsed.data.enableWebSearch) {
    throw badRequest("extract requires urls or enableWebSearch");
  }
  const estimate = Math.max(1, parsed.data.urls?.length ?? 1);
  await assertCredits(c.env, c.get("apiKeyId"), estimate);
  const started = await startExtract(c.env, parsed.data, c.get("apiKeyId"));
  return c.json({ success: true, id: started.id, url: started.url });
});

v2.get("/extract/:id", async (c) => {
  const status = await getExtractStatus(c.env, c.req.param("id"), c.get("apiKeyId"));
  if (!status) throw notFound("extract job not found");
  return c.json(status);
});

v2.post("/search", async (c) => {
  const parsed = searchRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid search request", parsed.error.flatten());
  await assertCredits(c.env, c.get("apiKeyId"), 1);
  const result = await searchWeb(c.env, parsed.data);
  await recordUsage(c.env, c.get("apiKeyId"), "search", result.data.web.length || 1);
  return c.json(result);
});

v2.post("/agent", async (c) => {
  const parsed = agentRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid agent request", parsed.error.flatten());
  await assertCredits(c.env, c.get("apiKeyId"), 5);
  const started = await startAgent(c.env, parsed.data, c.get("apiKeyId"));
  return c.json({ success: true, id: started.id, url: started.url });
});

v2.get("/agent/:jobId", async (c) => {
  const status = await getAgentStatus(c.env, c.req.param("jobId"), c.get("apiKeyId"));
  if (!status) throw notFound("agent job not found");
  return c.json(status);
});

v2.delete("/agent/:jobId", async (c) => {
  const ok = await cancelAgent(c.env, c.req.param("jobId"), c.get("apiKeyId"));
  if (!ok) throw notFound("agent job not found");
  return c.json({ success: true, status: "cancelled" });
});

v2.post("/parse", async (c) => {
  const parsed = parseRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid parse request", parsed.error.flatten());
  const { wantsOcr, maxPages } = parserOcrOptions(parsed.data.parsers);
  const cost = wantsOcr ? OCR_CREDITS_PER_PAGE * maxPages : 1;
  await assertCredits(c.env, c.get("apiKeyId"), cost);
  const result = await parseDocument(c.env, parsed.data);
  const usedOcr = Boolean(result.warning?.includes("OCR") || result.data.warning?.includes("OCR"));
  await recordUsage(c.env, c.get("apiKeyId"), usedOcr ? "ocr" : "parse", usedOcr ? cost : 1);
  return c.json(result);
});

v2.post("/interact", async (c) => {
  const parsed = interactRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid interact request", parsed.error.flatten());
  return c.json(await startInteract(c.env, parsed.data, c.get("apiKeyId")));
});

v2.get("/interact", async (c) => {
  return c.json(await listInteract(c.env, c.get("apiKeyId")));
});

v2.post("/interact/:sessionId/execute", async (c) => {
  const body = (await readJson(c)) as { url?: string; actions?: InteractRequest["actions"] };
  return c.json(await executeInteract(c.env, c.req.param("sessionId"), body, c.get("apiKeyId")));
});

v2.delete("/interact/:sessionId", async (c) => {
  return c.json(await deleteInteract(c.env, c.req.param("sessionId"), c.get("apiKeyId")));
});

v2.post("/monitor", async (c) => {
  const parsed = monitorCreateSchema.safeParse(await readJson(c));
  if (!parsed.success) throw badRequest("invalid monitor request", parsed.error.flatten());
  if (!parsed.data.url && !parsed.data.query) throw badRequest("monitor requires url or query");
  return c.json(await createMonitor(c.env, parsed.data, c.get("apiKeyId")), 201);
});

v2.get("/monitor", async (c) => {
  return c.json(await listMonitors(c.env, c.get("apiKeyId")));
});

v2.get("/monitor/:monitorId", async (c) => {
  return c.json(await getMonitor(c.env, c.req.param("monitorId"), c.get("apiKeyId")));
});

v2.delete("/monitor/:monitorId", async (c) => {
  return c.json(await deleteMonitor(c.env, c.req.param("monitorId"), c.get("apiKeyId")));
});

v2.post("/monitor/:monitorId/run", async (c) => {
  return c.json(await runMonitor(c.env, c.req.param("monitorId"), c.get("apiKeyId")));
});

v2.get("/monitor/:monitorId/checks", async (c) => {
  return c.json(await listChecks(c.env, c.req.param("monitorId"), c.get("apiKeyId")));
});

v2.get("/team/credit-usage", async (c) => c.json(await creditUsage(c.env, c.get("apiKeyId"))));
v2.get("/team/credit-usage/historical", async (c) =>
  c.json(await historicalUsage(c.env, c.get("apiKeyId"))),
);
v2.get("/team/token-usage", async (c) => c.json(await tokenUsage(c.env, c.get("apiKeyId"))));
v2.get("/team/token-usage/historical", async (c) =>
  c.json(await historicalUsage(c.env, c.get("apiKeyId"))),
);
v2.get("/team/queue-status", async (c) => c.json(await queueStatus(c.env, c.get("apiKeyId"))));
v2.get("/team/activity", async (c) => c.json(await recentActivity(c.env, c.get("apiKeyId"))));

v2.get("/team/threat-protection", (c) =>
  c.json({ success: true, data: { enabled: false, blocklist: [] } }),
);

v2.post("/search/research/papers", async (c) => {
  const body = (await readJson(c)) as { query?: string };
  if (!body.query) throw badRequest("query required");
  return c.json(await searchWeb(c.env, { query: `${body.query} site:arxiv.org`, limit: 10 }));
});

v2.get("/search/research/papers", async (c) => {
  const query = c.req.query("q") ?? c.req.query("query");
  if (!query) throw badRequest("query required");
  return c.json(await searchWeb(c.env, { query: `${query} site:arxiv.org`, limit: 10 }));
});

v2.post("/search/developer", async (c) => {
  const body = (await readJson(c)) as { query?: string };
  if (!body.query) throw badRequest("query required");
  return c.json(await searchWeb(c.env, { query: `${body.query} site:github.com`, limit: 10 }));
});

v2.post("/feedback", (c) => c.json({ success: true }));

v2.post("/support/ask", (c) =>
  c.json({
    success: true,
    data: {
      answer:
        "Flarecrawl is a Cloudflare-native Firecrawl-shaped API. See / and docs/PRD.md. Persistent Playwright interact sessions are one-shot (scrape actions / POST /v2/interact).",
    },
  }),
);

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw badRequest("invalid json");
  }
}
