import { getCloudflareContext } from "@opennextjs/cloudflare";

function fromProcess(): CloudflareEnv {
  return {
    CF_ACCESS_AUD: process.env.CF_ACCESS_AUD ?? "",
    CF_ACCESS_TEAM_DOMAIN: process.env.CF_ACCESS_TEAM_DOMAIN ?? "",
    CF_ACCESS_JWKS_URL: process.env.CF_ACCESS_JWKS_URL ?? "",
    FLARECRAWL_API_URL:
      process.env.FLARECRAWL_API_URL ??
      process.env.NEXT_PUBLIC_API_URL ??
      "http://127.0.0.1:8787",
    FLARECRAWL_PLAYGROUND_KEY: process.env.FLARECRAWL_PLAYGROUND_KEY ?? "",
    ADMIN_TOKEN: process.env.ADMIN_TOKEN ?? "",
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8787",
    PLAYGROUND_RATE_LIMIT_PER_MIN:
      process.env.PLAYGROUND_RATE_LIMIT_PER_MIN ?? "20",
  };
}

export async function getEnv(): Promise<CloudflareEnv> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return env as CloudflareEnv;
  } catch {
    return fromProcess();
  }
}

export function apiBase(env: CloudflareEnv): string {
  return (
    env.FLARECRAWL_API_URL ||
    env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8787"
  ).replace(/\/$/, "");
}

/**
 * Prefer per-user key via admin mint; fall back to shared FLARECRAWL_PLAYGROUND_KEY.
 */
export async function playgroundKeyFor(
  env: CloudflareEnv,
  email: string,
): Promise<string> {
  const admin = env.ADMIN_TOKEN;
  if (admin) {
    const res = await fetch(`${apiBase(env)}/admin/playground-keys`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${admin}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email }),
    });
    if (res.ok) {
      const data = (await res.json()) as { key?: string };
      if (data.key) return data.key;
    }
  }
  if (env.FLARECRAWL_PLAYGROUND_KEY) return env.FLARECRAWL_PLAYGROUND_KEY;
  throw new Error(
    "No playground key: set ADMIN_TOKEN (per-user mint) or FLARECRAWL_PLAYGROUND_KEY",
  );
}
