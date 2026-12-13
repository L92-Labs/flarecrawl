/**
 * Composable middleware factories shared across route modules.
 * Kept tiny and dependency-free.
 */
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./config";
import { logger, REQUEST_ID_VAR } from "./logger";

/** Common Hono context shape used by the app and all sub-routers. */
export type AppContext = {
  Bindings: AppEnv;
  Variables: { [REQUEST_ID_VAR]: string; apiKeyId: string };
};

/**
 * Attaches a per-request id (from `x-request-id` if provided, otherwise a
 * fresh UUID) to the Hono context so the logger and downstream handlers
 * can correlate log lines with a single request.
 */
export const requestIdMiddleware = (): MiddlewareHandler<AppContext> => {
  return async (c, next) => {
    const id = c.req.header("x-request-id") || crypto.randomUUID();
    c.set(REQUEST_ID_VAR, id);
    await next();
  };
};

/**
 * Emits one structured log line per request with method, path, status,
 * and duration in milliseconds. Runs after downstream handlers so the
 * response status is populated.
 */
export const accessLogMiddleware = (): MiddlewareHandler<AppContext> => {
  return async (c, next) => {
    const startedAt = Date.now();
    await next();
    logger.info(c, "request", {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      duration_ms: Date.now() - startedAt,
    });
  };
};
