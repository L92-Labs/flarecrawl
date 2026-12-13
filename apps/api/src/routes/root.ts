/**
 * Root route: public greeting. The `flarecrawl` token is preserved
 * verbatim so the renderer substitutes the configured project name.
 */
import { Hono } from "hono";
import type { AppContext } from "../middleware";
import { logger } from "../logger";

export const root = new Hono<AppContext>();

root.get("/", (c) => {
  logger.info(c, "greeting");
  return c.json({
    ok: true,
    name: "flarecrawl",
    message: "Firecrawl-shaped scrape API on Cloudflare",
    docs: "/docs",
    openapi: "/openapi.json",
    endpoints: {
      scrape: "POST /v2/scrape",
      crawl: "POST /v2/crawl",
      map: "POST /v2/map",
      search: "POST /v2/search",
      extract: "POST /v2/extract",
      batch: "POST /v2/batch/scrape",
      agent: "POST /v2/agent",
      parse: "POST /v2/parse",
      mcp: "/mcp",
    },
  });
});
