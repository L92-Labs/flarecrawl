import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import {
  agentRequestSchema,
  batchScrapeRequestSchema,
  crawlRequestSchema,
  extractRequestSchema,
  mapRequestSchema,
  scrapeRequestSchema,
  searchRequestSchema,
} from "@flarecrawl/shared";
import type { AppEnv } from "./config";
import { startAgent, getAgentStatus } from "./core/agent";
import { authenticateApiKey } from "./core/auth";
import { startBatchScrape } from "./core/batch";
import { getCrawlStatus, startCrawl } from "./core/crawl";
import { startExtract } from "./core/extract";
import { mapSite } from "./core/map";
import { scrapeUrl } from "./core/scrape";
import { searchWeb } from "./core/search";
import { assertCredits, assertRateLimit, recordUsage } from "./core/usage";
import { HTTPError } from "./errors";
import { MEDIA_CREDITS } from "./core/media";
import { formatNames } from "@flarecrawl/shared";

function jsonResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  };
}

function errorResult(error: unknown) {
  const message =
    error instanceof HTTPError
      ? error.message
      : error instanceof Error && error.name === "ZodError"
        ? "invalid request"
        : "internal error";
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}

export function buildMcpServer(env: AppEnv, request: Request): McpServer {
  const server = new McpServer({
    name: "flarecrawl",
    version: "0.1.0",
  });

  const gate = async (cost = 1) => {
    const key = await authenticateApiKey(env, request.headers.get("authorization"));
    await assertRateLimit(env, key.id);
    if (cost > 0) await assertCredits(env, key.id, cost);
    return key;
  };

  server.registerTool(
    "scrape",
    {
      description: "Scrape a URL. formats: markdown, html, rawHtml, links, json, summary, images, branding, product, menu, screenshot, question, highlights.",
      inputSchema: z.object({
        url: z.string().url(),
        formats: z.array(z.string()).optional(),
        strategy: z.enum(["auto", "fetch", "kitesurf", "browser"]).optional(),
        trace: z.boolean().optional(),
      }),
    },
    async (args) => {
      try {
        const parsed = scrapeRequestSchema.parse(args);
        const names = formatNames(parsed.formats);
        const cost = names.includes("audio") || names.includes("video") ? 1 + MEDIA_CREDITS : 1;
        const key = await gate(cost);
        const data = await scrapeUrl(env, parsed);
        await recordUsage(env, key.id, "scrape", cost);
        return jsonResult({ success: true, data });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "crawl",
    {
      description: "Start a crawl job from a seed URL.",
      inputSchema: z.object({
        url: z.string().url(),
        limit: z.number().int().optional(),
        maxDiscoveryDepth: z.number().int().optional(),
        strategy: z.enum(["auto", "fetch", "kitesurf", "browser"]).optional(),
      }),
    },
    async (args) => {
      try {
        const parsed = crawlRequestSchema.parse(args);
        const key = await gate(Math.max(1, parsed.limit ?? 10));
        return jsonResult(await startCrawl(env, parsed, key.id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "check_crawl_status",
    {
      description: "Check the status of a crawl job.",
      inputSchema: z.object({ id: z.string().uuid() }),
    },
    async ({ id }) => {
      try {
        const key = await gate(0);
        return jsonResult(await getCrawlStatus(env, id, key.id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "map",
    {
      description: "Discover links from a URL without a full crawl.",
      inputSchema: z.object({
        url: z.string().url(),
        search: z.string().optional(),
        includeSubdomains: z.boolean().optional(),
        limit: z.number().int().optional(),
      }),
    },
    async (args) => {
      try {
        const key = await gate(1);
        const result = await mapSite(env, mapRequestSchema.parse(args));
        await recordUsage(env, key.id, "map", 1);
        return jsonResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "extract",
    {
      description: "Extract structured JSON from one or more URLs.",
      inputSchema: z.object({
        urls: z.array(z.string().url()),
        prompt: z.string().optional(),
        strategy: z.enum(["auto", "fetch", "kitesurf", "browser"]).optional(),
      }),
    },
    async (args) => {
      try {
        const parsed = extractRequestSchema.parse(args);
        const key = await gate(Math.max(1, parsed.urls?.length ?? 1));
        return jsonResult(await startExtract(env, parsed, key.id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "search",
    {
      description: "Search the web (DuckDuckGo) and optionally scrape results.",
      inputSchema: z.object({
        query: z.string(),
        limit: z.number().int().optional(),
      }),
    },
    async (args) => {
      try {
        const key = await gate(1);
        const result = await searchWeb(env, searchRequestSchema.parse(args));
        await recordUsage(env, key.id, "search", result.data.web.length || 1);
        return jsonResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "agent",
    {
      description: "Start a research agent job (search + scrape + synthesize).",
      inputSchema: z.object({
        prompt: z.string(),
        urls: z.array(z.string().url()).optional(),
      }),
    },
    async (args) => {
      try {
        const key = await gate(5);
        return jsonResult(await startAgent(env, agentRequestSchema.parse(args), key.id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "check_agent_status",
    {
      description: "Poll an agent job.",
      inputSchema: z.object({ id: z.string() }),
    },
    async ({ id }) => {
      try {
        const key = await gate(0);
        return jsonResult(await getAgentStatus(env, id, key.id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "batch_scrape",
    {
      description: "Start an async batch scrape job.",
      inputSchema: z.object({
        urls: z.array(z.string().url()),
        strategy: z.enum(["auto", "fetch", "kitesurf", "browser"]).optional(),
      }),
    },
    async (args) => {
      try {
        const parsed = batchScrapeRequestSchema.parse(args);
        const key = await gate(Math.max(1, parsed.urls?.length ?? 1));
        return jsonResult(await startBatchScrape(env, parsed, key.id));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

export function mcpFetch(
  request: Request,
  env: AppEnv,
  ctx: ExecutionContext,
): Promise<Response> {
  return createMcpHandler(() => buildMcpServer(env, request), {
    route: "/mcp",
    corsOptions: {
      origin: "*",
      methods: "GET,POST,DELETE,OPTIONS",
      headers: "Authorization,Content-Type,Accept",
    },
  })(request, env, ctx);
}
