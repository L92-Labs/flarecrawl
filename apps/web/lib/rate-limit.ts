/**
 * Best-effort IP rate limit using the Cache API (no extra bindings).
 * Returns null when allowed, or a 429 Response when over limit.
 */
export async function rateLimitIp(
  request: Request,
  opts: { limit: number; windowSec?: number; prefix?: string },
): Promise<Response | null> {
  const limit = Math.max(1, opts.limit);
  const windowSec = opts.windowSec ?? 60;
  const prefix = opts.prefix ?? "pg";
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";

  // Local next/dev: skip so agents aren't blocked.
  if (ip === "unknown" || ip === "127.0.0.1" || ip === "::1") {
    return null;
  }

  const bucket = Math.floor(Date.now() / (windowSec * 1000));
  const cacheKey = new Request(
    `https://flarecrawl.rate/${prefix}/${ip}/${bucket}`,
  );
  const cache = (caches as unknown as { default: Cache }).default;

  let count = 0;
  const hit = await cache.match(cacheKey);
  if (hit) {
    count = Number(hit.headers.get("x-count") || "0") || 0;
  }
  count += 1;

  const headers = new Headers({
    "x-count": String(count),
    "cache-control": `max-age=${windowSec}`,
    "content-type": "text/plain",
  });
  await cache.put(cacheKey, new Response("1", { headers }));

  if (count > limit) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "rate_limited",
          message: `Public playground limit: ${limit} requests per ${windowSec}s. Self-host or use your own fc- API key.`,
        },
      },
      {
        status: 429,
        headers: {
          "retry-after": String(windowSec),
          "x-ratelimit-limit": String(limit),
        },
      },
    );
  }
  return null;
}
