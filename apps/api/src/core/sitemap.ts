import { assertPublicHttpUrl, fetchPublicHttp } from "../url-policy";

export function pathAllowed(
  url: string,
  includePaths?: string[],
  excludePaths?: string[],
  regexOnFullURL = false,
): boolean {
  const target = regexOnFullURL ? url : new URL(url).pathname;
  if (excludePaths?.length && excludePaths.some((pattern) => safeMatch(target, pattern))) {
    return false;
  }
  if (includePaths?.length) {
    return includePaths.some((pattern) => safeMatch(target, pattern));
  }
  return true;
}

function safeMatch(path: string, pattern: string): boolean {
  if (pattern.length > 200) return false;
  try {
    return new RegExp(pattern).test(path);
  } catch {
    return path.includes(pattern);
  }
}

export async function fetchSitemapUrls(
  seed: string,
  fetchImpl: typeof fetch = fetch.bind(globalThis),
): Promise<string[]> {
  const origin = new URL(seed).origin;
  const targets = [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
  const out: string[] = [];
  for (const target of targets) {
    try {
      const { response } = await fetchPublicHttp(
        target,
        { headers: { accept: "application/xml,text/xml,*/*" } },
        fetchImpl,
      );
      if (!response.ok) continue;
      const xml = await response.text();
      out.push(
        ...parseSitemap(xml, origin).filter((loc) => {
          try {
            assertPublicHttpUrl(loc);
            return true;
          } catch {
            return false;
          }
        }),
      );
    } catch {
      // ignore missing sitemaps
    }
  }
  return [...new Set(out)];
}

export function parseSitemap(xml: string, origin: string): string[] {
  const locs = [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((m) => m[1].trim());
  const resolved: string[] = [];
  for (const loc of locs) {
    try {
      const url = new URL(loc, origin).toString();
      if (url.startsWith("http")) resolved.push(url);
    } catch {
      // skip
    }
  }
  return resolved;
}
