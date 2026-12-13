import type { Strategy } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { HTTPError } from "../errors";
import { contentScore, extractPage } from "../html";
import { CdpProvider } from "./cdp";
import { FetchProvider, type FetchImpl } from "./fetch";
import { KitesurfProvider } from "./kitesurf";
import { QuickActionProvider } from "./quick-action";
import type { RendererProvider, RenderRequest, RenderResult } from "./types";

const SCORE_THRESHOLD = 0.5;

export type RouterEnv = Pick<AppEnv, "BROWSER" | "AI" | "CACHE" | "DATA" | "DB" | "CRAWL_QUEUE" | "CORS_ORIGINS" | "ADMIN_TOKEN"> &
  Partial<AppEnv>;

export function ladderFor(
  strategy: Strategy,
  env: AppEnv,
  fetchImpl?: FetchImpl,
): RendererProvider[] {
  const fetchProvider = new FetchProvider(env, fetchImpl);
  const kitesurf = new KitesurfProvider(env.BROWSER);
  const quick = new QuickActionProvider(env.BROWSER);
  const cdp = new CdpProvider(env.BROWSER);
  switch (strategy) {
    case "fetch":
      return [fetchProvider];
    case "kitesurf":
      return [kitesurf, fetchProvider];
    case "browser":
      return [quick, cdp];
    default:
      return [fetchProvider, kitesurf, quick];
  }
}

export async function executeRender(
  req: RenderRequest,
  strategy: Strategy,
  env: AppEnv,
  fetchImpl?: FetchImpl,
): Promise<RenderResult> {
  const providers = ladderFor(strategy, env, fetchImpl).filter((p) => p.supports(req));
  if (providers.length === 0) {
    throw new Error(`no renderer available for strategy ${strategy}`);
  }
  const traces = [];
  let lastError: unknown;
  for (const [index, provider] of providers.entries()) {
    try {
      const result = await provider.render(req);
      if (result.nativeMarkdown) {
        traces.push(...result.trace);
        result.trace = traces;
        return result;
      }
      const extracted = await extractPage(result.html, req.url);
      const score = contentScore(extracted, result.statusCode);
      traces.push(...result.trace);
      const shouldEscalate =
        strategy === "auto" && score < SCORE_THRESHOLD && index < providers.length - 1;
      if (!shouldEscalate) {
        result.trace = traces;
        if (!result.markdown) result.markdown = extracted.markdown;
        if (!result.links) result.links = extracted.links;
        if (result.title == null) result.title = extracted.title;
        if (result.description == null) result.description = extracted.description;
        return result;
      }
      traces[traces.length - 1] = {
        ...traces[traces.length - 1],
        reason: `low content score ${score.toFixed(2)}; escalating`,
      };
    } catch (error) {
      if (error instanceof HTTPError) throw error;
      lastError = error;
      traces.push({
        tier: provider.name,
        ok: false,
        durationMs: 0,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  throw lastError instanceof Error ? lastError : new Error("all renderers failed");
}
