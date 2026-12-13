import {
  DEFAULT_MAP_LIMIT,
  type MapRequest,
  type MapResponse,
} from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { scrapeUrl } from "./scrape";
import { fetchSitemapUrls } from "./sitemap";
import { normalizeUrl, sameOrigin, assertPublicHttpUrl } from "../url-policy";

export async function mapSite(env: AppEnv, input: MapRequest): Promise<MapResponse> {
  assertPublicHttpUrl(input.url);
  const seed = normalizeUrl(input.url, input.ignoreQueryParameters ?? false);
  const limit = input.limit ?? DEFAULT_MAP_LIMIT;
  const maxDepth = input.maxDiscoveryDepth ?? 0;
  const sitemapMode = input.sitemap ?? "include";
  const strategy = input.strategy ?? "fetch";
  const seen = new Set<string>();
  const links: string[] = [];
  const search = input.search?.toLowerCase();

  const push = (raw: string): boolean => {
    if (links.length >= limit) return false;
    let next: string;
    try {
      next = normalizeUrl(raw, input.ignoreQueryParameters ?? false);
    } catch {
      return false;
    }
    if (seen.has(next)) return false;
    if (!sameOrigin(seed, next, input.includeSubdomains ?? true)) return false;
    if (search && !next.toLowerCase().includes(search)) return false;
    seen.add(next);
    links.push(next);
    return true;
  };

  if (sitemapMode !== "skip") {
    const sitemap = await fetchSitemapUrls(seed);
    for (const url of sitemap) {
      if (!push(url)) break;
    }
  }

  if (sitemapMode === "only") {
    return { success: true, links };
  }

  push(seed);

  // BFS: depth 0 scrapes the seed; deeper levels scrape discovered pages for more links.
  let frontier = [seed];
  for (let depth = 0; depth <= maxDepth && links.length < limit && frontier.length; depth++) {
    const nextFrontier: string[] = [];
    for (const url of frontier) {
      if (links.length >= limit) break;
      let pageLinks: string[] = [];
      try {
        const page = await scrapeUrl(env, {
          url,
          formats: ["links"],
          strategy,
        });
        pageLinks = page.links ?? [];
      } catch {
        continue;
      }
      for (const raw of pageLinks) {
        const added = push(raw);
        if (added && depth < maxDepth) {
          nextFrontier.push(links[links.length - 1]!);
        }
        if (links.length >= limit) break;
      }
    }
    frontier = nextFrontier;
  }

  return { success: true, links };
}
