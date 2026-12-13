/**
 * Typed view of the Worker's runtime bindings.
 *
 * Workers does not expose `process.env`; all runtime configuration is
 * delivered through `c.env`. This module derives a typed {@link Config}
 * from those bindings so the rest of the app can stay unit-testable.
 */
import type { CrawlQueueMessage } from "./core/types";

export type AiBinding = {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
};

export interface AppEnv {
  readonly CACHE: KVNamespace;
  readonly DATA: R2Bucket;
  readonly DB: D1Database;
  readonly CRAWL_QUEUE: Queue<CrawlQueueMessage>;
  readonly BROWSER?: Fetcher;
  readonly AI?: AiBinding;
  readonly CORS_ORIGINS: string;
  readonly ADMIN_TOKEN?: string;
  /** AES wrap secret for playground key ciphertext (falls back to ADMIN_TOKEN). */
  readonly PLAYGROUND_WRAP_KEY?: string;
}

export interface Config {
  readonly corsOrigins: ReadonlySet<string>;
}

function parseList(raw: string): ReadonlySet<string> {
  const out = new Set<string>();
  for (const piece of (raw ?? "").split(",")) {
    const value = piece.trim();
    if (value) out.add(value);
  }
  return out;
}

export function loadConfig(env: AppEnv): Config {
  return {
    corsOrigins: parseList(env.CORS_ORIGINS),
  };
}
