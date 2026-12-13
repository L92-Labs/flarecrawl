import {
  DEFAULT_SEARCH_LIMIT,
  sourceNames,
  type SearchRequest,
  type SearchResponse,
  type SearchResult,
} from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { extractHighlights } from "../html";
import { scrapeUrl } from "./scrape";
import { assertPublicHttpUrl } from "../url-policy";

export function parseDuckDuckGoHtml(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  const re =
    /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const href = unwrapDdg(match[1]);
    if (!href || seen.has(href)) continue;
    try {
      assertPublicHttpUrl(href);
    } catch {
      continue;
    }
    seen.add(href);
    const snippetMatch = html
      .slice(match.index, match.index + 800)
      .match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i);
    results.push({
      url: href,
      title: stripTags(match[2]),
      description: snippetMatch ? stripTags(snippetMatch[1]) : null,
    });
  }
  return results;
}

/** Best-effort news vertical parse (DDG HTML + news query modifiers). */
export function parseDuckDuckGoNewsHtml(html: string): SearchResult[] {
  const base = parseDuckDuckGoHtml(html);
  if (base.length) return base.map((hit) => ({ ...hit, category: "news" }));
  // Fallback: generic result links when class names differ on news vertical.
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(https?:\/\/[^"]+|\/\/duckduckgo\.com\/l\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const href = unwrapDdg(match[1]);
    if (!href || seen.has(href)) continue;
    if (/duckduckgo\.com|duck\.com/i.test(href)) continue;
    try {
      assertPublicHttpUrl(href);
    } catch {
      continue;
    }
    seen.add(href);
    results.push({
      url: href,
      title: stripTags(match[2]) || null,
      description: null,
      category: "news",
    });
  }
  return results;
}

/**
 * Bing Images HTML (DDG's images vertical is JS/API-gated from Workers).
 * Prefer `class="iusc" m="…"` JSON blobs; fall back to entity-encoded fields.
 */
export function parseBingImagesHtml(html: string): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  const push = (imageUrl: string, title: string | null, pageUrl: string | null) => {
    if (!imageUrl || seen.has(imageUrl)) return;
    try {
      assertPublicHttpUrl(imageUrl);
    } catch {
      return;
    }
    if (pageUrl) {
      try {
        assertPublicHttpUrl(pageUrl);
      } catch {
        pageUrl = null;
      }
    }
    seen.add(imageUrl);
    results.push({
      url: imageUrl,
      title,
      description: pageUrl,
      category: "images",
    });
  };

  const iuscRes = [
    /class="[^"]*\biusc\b[^"]*"[^>]*\sm="([^"]+)"/gi,
    /\sm="([^"]+)"[^>]*class="[^"]*\biusc\b[^"]*"/gi,
  ];
  let match: RegExpExecArray | null;
  for (const iuscRe of iuscRes) {
    while ((match = iuscRe.exec(html))) {
      try {
        const decoded = decodeHtmlEntities(match[1]);
        const meta = JSON.parse(decoded) as {
          murl?: string;
          purl?: string;
          t?: string;
        };
        if (meta.murl) push(meta.murl, meta.t ?? null, meta.purl ?? null);
      } catch {
        // skip malformed blob
      }
    }
  }

  if (results.length) return results;

  const entityRe =
    /murl&quot;:&quot;(https?:\/\/.+?)&quot;[\s\S]{0,800}?purl&quot;:&quot;(https?:\/\/.+?)&quot;[\s\S]{0,400}?t&quot;:&quot;(.+?)&quot;/gi;
  while ((match = entityRe.exec(html))) {
    push(decodeHtmlEntities(match[1]), decodeHtmlEntities(match[3]) || null, decodeHtmlEntities(match[2]));
  }
  if (results.length) return results;

  const murlOnly = /murl&quot;:&quot;(https?:\/\/.+?)&quot;/gi;
  while ((match = murlOnly.exec(html))) {
    push(decodeHtmlEntities(match[1]), null, null);
  }
  return results;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function unwrapDdg(href: string): string | null {
  try {
    const url = new URL(href, "https://html.duckduckgo.com/");
    const uddg = url.searchParams.get("uddg");
    if (uddg) return uddg;
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
    return null;
  } catch {
    return null;
  }
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function matchesDomainList(host: string, domains: string[]): boolean {
  return domains.some((domain) => {
    const needle = domain.replace(/^www\./, "").toLowerCase();
    return host === needle || host.endsWith(`.${needle}`);
  });
}

export async function searchWeb(env: AppEnv, input: SearchRequest): Promise<SearchResponse> {
  const limit = input.limit ?? DEFAULT_SEARCH_LIMIT;
  const page = input.page ?? 1;
  const sources = sourceNames(input.sources);
  const wantWeb = sources.includes("web") || sources.length === 0;
  const wantNews = sources.includes("news");
  const wantImages = sources.includes("images");
  const warnings: string[] = [];

  const fetchDdg = async (params: Record<string, string>) => {
    const query = new URLSearchParams(params);
    if (input.country) query.set("kl", `${input.country.toLowerCase()}-en`);
    if (input.safe) query.set("kp", "1");
    const ddg = `https://html.duckduckgo.com/html/?${query.toString()}`;
    const response = await fetch(ddg, {
      headers: {
        accept: "text/html",
        "user-agent": "Flarecrawl/0.1 (+https://github.com/L92-Labs/flarecrawl)",
      },
    });
    return response.text();
  };

  let web: SearchResult[] = [];
  if (wantWeb) {
    const html = await fetchDdg({ q: input.query });
    web = parseDuckDuckGoHtml(html);
  }

  let news: SearchResult[] = [];
  if (wantNews) {
    const html = await fetchDdg({ q: input.query, iar: "news" });
    news = parseDuckDuckGoNewsHtml(html);
    if (!news.length) {
      // Fallback: bias the query toward news publishers.
      const html = await fetchDdg({ q: `${input.query} news` });
      news = parseDuckDuckGoHtml(html).map((hit) => ({ ...hit, category: "news" }));
    }
  }

  let images: SearchResult[] = [];
  if (wantImages) {
    const params = new URLSearchParams({
      q: input.query,
      form: "HDRSC2",
      first: String((page - 1) * limit + 1),
    });
    if (input.country) params.set("cc", input.country.toLowerCase());
    if (input.safe) params.set("adlt", "strict");
    const bing = `https://www.bing.com/images/search?${params.toString()}`;
    const response = await fetch(bing, {
      headers: {
        accept: "text/html",
        "user-agent": "Flarecrawl/0.1 (+https://github.com/L92-Labs/flarecrawl)",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    images = parseBingImagesHtml(await response.text());
    if (!images.length) {
      warnings.push("images vertical returned no results (Bing HTML empty or markup changed)");
    }
  }

  const filterDomains = (hits: SearchResult[]) => {
    let out = hits;
    if (input.includeDomains?.length) {
      out = out.filter((hit) => {
        const host = hostOf(hit.url) ?? (hit.description ? hostOf(hit.description) : null);
        return host ? matchesDomainList(host, input.includeDomains ?? []) : false;
      });
    }
    if (input.excludeDomains?.length) {
      out = out.filter((hit) => {
        const host = hostOf(hit.url) ?? (hit.description ? hostOf(hit.description) : null);
        return host ? !matchesDomainList(host, input.excludeDomains ?? []) : true;
      });
    }
    return out;
  };

  web = filterDomains(web);
  news = filterDomains(news);
  images = filterDomains(images);

  const offset = (page - 1) * limit;
  web = web.slice(offset, offset + limit);
  news = news.slice(offset, offset + limit);
  images = images.slice(0, limit);

  if (input.highlights !== false) {
    const decorate = async (hits: SearchResult[]) =>
      Promise.all(
        hits.map(async (hit) => ({
          ...hit,
          highlights: await extractHighlights(
            `${hit.title ?? ""} ${hit.description ?? ""}`,
            input.query,
            2,
          ),
        })),
      );
    if (web.length) web = await decorate(web);
    if (news.length) news = await decorate(news);
    if (images.length) images = await decorate(images);
  }

  if (input.scrapeOptions && web.length) {
    const scraped: SearchResult[] = [];
    for (const hit of web) {
      try {
        const pageData = await scrapeUrl(env, {
          url: hit.url,
          ...input.scrapeOptions,
          strategy: input.strategy ?? input.scrapeOptions.strategy,
        });
        scraped.push({
          ...hit,
          markdown: pageData.markdown,
          html: pageData.html,
          rawHtml: pageData.rawHtml,
          links: pageData.links,
          metadata: pageData.metadata,
        });
      } catch {
        if (!input.ignoreInvalidURLs) scraped.push(hit);
      }
    }
    web = scraped;
  }

  const data: SearchResponse["data"] = { web: wantWeb ? web : [] };
  if (wantNews) data.news = news;
  if (wantImages) data.images = images;
  return {
    success: true,
    data,
    ...(warnings.length ? { warning: warnings.join("; ") } : {}),
  };
}
