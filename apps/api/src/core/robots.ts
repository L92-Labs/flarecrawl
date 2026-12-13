/** Minimal robots.txt allow check for crawl politeness. */

type RobotsRules = {
  allow: string[];
  disallow: string[];
  crawlDelayMs: number;
};

const cache = new Map<string, { at: number; rules: RobotsRules }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_DELAY_MS = 250;

function originOf(url: string): string {
  return new URL(url).origin;
}

function parseRobots(text: string, userAgent = "Flarecrawl"): RobotsRules {
  const lines = text.split(/\r?\n/);
  let inAgent = false;
  let starred = false;
  const allow: string[] = [];
  const disallow: string[] = [];
  let crawlDelayMs = DEFAULT_DELAY_MS;
  const ua = userAgent.toLowerCase();

  for (const raw of lines) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      const v = value.toLowerCase();
      inAgent = v === "*" || v === ua || ua.startsWith(v);
      if (v === "*") starred = true;
      continue;
    }
    if (!inAgent && !starred) continue;
    if (!inAgent) continue;
    if (key === "allow") allow.push(value || "/");
    if (key === "disallow") disallow.push(value);
    if (key === "crawl-delay") {
      const sec = Number(value);
      if (Number.isFinite(sec) && sec >= 0) {
        crawlDelayMs = Math.min(10_000, Math.max(DEFAULT_DELAY_MS, sec * 1000));
      }
    }
  }
  return { allow, disallow, crawlDelayMs };
}

function pathMatches(pathname: string, pattern: string): boolean {
  if (!pattern) return false;
  if (pattern === "/") return true;
  return pathname.startsWith(pattern);
}

export async function robotsForUrl(
  url: string,
  userAgent = "Flarecrawl",
): Promise<RobotsRules> {
  const origin = originOf(url);
  const hit = cache.get(origin);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rules;

  let rules: RobotsRules = {
    allow: [],
    disallow: [],
    crawlDelayMs: DEFAULT_DELAY_MS,
  };
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      redirect: "follow",
      headers: { "user-agent": userAgent },
      signal: AbortSignal.timeout(3_000),
    });
    if (res.ok) {
      rules = parseRobots(await res.text(), userAgent);
    }
  } catch {
    // Fail open if robots.txt unreachable.
  }
  cache.set(origin, { at: Date.now(), rules });
  return rules;
}

export async function robotsAllowed(
  url: string,
  userAgent = "Flarecrawl",
): Promise<{ allowed: boolean; crawlDelayMs: number }> {
  const rules = await robotsForUrl(url, userAgent);
  const pathname = new URL(url).pathname || "/";
  let allowed = true;
  for (const d of rules.disallow) {
    if (pathMatches(pathname, d)) allowed = false;
  }
  for (const a of rules.allow) {
    if (pathMatches(pathname, a)) allowed = true;
  }
  // Empty disallow → allow all
  if (rules.disallow.length === 0) allowed = true;
  return { allowed, crawlDelayMs: rules.crawlDelayMs };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
