import { requireAccess } from "./access";
import { apiBase, getEnv, playgroundKeyFor } from "./env";
import { rateLimitIp } from "./rate-limit";

const DEFAULT_PUBLIC_RPM = 20;

/** Access-gated (or public) proxy to the Flarecrawl API with a playground key. */
export async function proxyPlaygroundApi(
  request: Request,
  path: string,
  init?: { method?: string; body?: unknown; query?: string },
): Promise<Response> {
  const env = await getEnv();
  const gate = await requireAccess(request, env);
  if ("error" in gate) return gate.error;

  if (gate.identity.public) {
    const rpm = Number(env.PLAYGROUND_RATE_LIMIT_PER_MIN || DEFAULT_PUBLIC_RPM);
    const limited = await rateLimitIp(request, { limit: rpm, windowSec: 60 });
    if (limited) return limited;
  }

  let key: string;
  try {
    key = await playgroundKeyFor(env, gate.identity.email);
  } catch (e) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "service_unavailable",
          message:
            e instanceof Error ? e.message : "playground key unavailable",
        },
      },
      { status: 503 },
    );
  }

  const method = init?.method ?? request.method;
  let bodyText: string | undefined;
  if (init?.body !== undefined) {
    bodyText = JSON.stringify(init.body);
  } else if (method !== "GET" && method !== "HEAD") {
    try {
      bodyText = await request.text();
    } catch {
      bodyText = undefined;
    }
  }

  const qs = init?.query ? `?${init.query}` : "";
  const upstream = await fetch(`${apiBase(env)}${path}${qs}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(bodyText ? { "content-type": "application/json" } : {}),
      "x-flarecrawl-playground": gate.identity.email,
    },
    body: bodyText,
  });

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: {
      "content-type":
        upstream.headers.get("content-type") ?? "application/json",
    },
  });
}
