/**
 * flarecrawl API — Cloudflare Worker entrypoint.
 *
 * Hono handles REST; `createMcpHandler` serves `/mcp`. Crawl work lands
 * on a Queue consumer so scrape stays on the request path.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppEnv } from "./config";
import { handleCrawlBatch } from "./core/crawl";
import { runDueMonitors } from "./core/monitor";
import type { CrawlQueueMessage } from "./core/types";
import { errorHandler } from "./errors";
import { logger } from "./logger";
import { mcpFetch } from "./mcp";
import {
  accessLogMiddleware,
  requestIdMiddleware,
  type AppContext,
} from "./middleware";
import { admin } from "./routes/admin";
import { docs } from "./routes/docs";
import { health } from "./routes/health";
import { root } from "./routes/root";
import { v2 } from "./routes/v2";

const app = new Hono<AppContext>();

app.onError(errorHandler);

app.notFound((c) => {
  logger.info(c, "not_found", { method: c.req.method, path: c.req.path });
  return c.json({ ok: false, error: { code: "not_found", message: "not found" } }, 404);
});

app.use("*", requestIdMiddleware());
app.use("*", accessLogMiddleware());

app.use(
  "*",
  cors({
    origin: (origin, c) => {
      const path = new URL(c.req.url).pathname;
      if (path === "/docs" || path === "/openapi.json") return origin || "*";
      const allowed = new Set(
        (c.env.CORS_ORIGINS ?? "")
          .split(",")
          .map((value: string) => value.trim())
          .filter(Boolean),
      );
      return allowed.has(origin) ? origin : "";
    },
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowHeaders: ["Authorization", "Content-Type", "x-request-id"],
  }),
);

app.route("/", root);
app.route("/", health);
app.route("/", docs);
app.route("/admin", admin);
app.route("/v2", v2);

const worker = {
  async fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      return mcpFetch(request, env, ctx);
    }
    return app.fetch(request, env, ctx);
  },
  async queue(
    batch: MessageBatch<CrawlQueueMessage>,
    env: AppEnv,
  ): Promise<void> {
    await handleCrawlBatch(
      batch.messages.map((message) => message.body),
      env,
    );
    for (const message of batch.messages) message.ack();
  },
  async scheduled(_controller: ScheduledController, env: AppEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runDueMonitors(env));
  },
};

export default worker;
export type { AppEnv };
export { handleCrawlBatch };
