import { createRemoteJWKSet, jwtVerify } from "jose";

export type AccessIdentity = {
  email: string;
  /** true when the playground is running without Cloudflare Access (public demo / local). */
  public: boolean;
};

function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Stable anon email for shared playground key minting / usage attribution. */
export async function anonEmailFromIp(ip: string): Promise<string> {
  const data = new TextEncoder().encode(ip);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
  return `anon-${hex}@public.flarecrawl`;
}

/** Prefer Access edge header; fall back to CF_Authorization cookie (same-origin /api). */
export function accessJwtFromRequest(request: Request): string | null {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header?.trim()) return header.trim();

  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Playground gate.
 * - Empty CF_ACCESS_AUD → public/local mode (no Access). Identity is IP-hashed
 *   anon email when a client IP is present, else `dev@local` for next/wrangler.
 * - Otherwise require + verify JWT against team JWKS (header or cookie).
 */
export async function requireAccess(
  request: Request,
  env: CloudflareEnv,
): Promise<{ identity: AccessIdentity } | { error: Response }> {
  if (!env.CF_ACCESS_AUD) {
    const ip = clientIp(request);
    if (ip === "unknown") {
      return { identity: { email: "dev@local", public: true } };
    }
    return {
      identity: { email: await anonEmailFromIp(ip), public: true },
    };
  }

  const jwt = accessJwtFromRequest(request);
  if (!jwt) {
    return {
      error: Response.json({ error: "missing Access JWT" }, { status: 401 }),
    };
  }

  const team =
    (env.CF_ACCESS_TEAM_DOMAIN || "").replace(/\/$/, "") ||
    (env.CF_ACCESS_JWKS_URL
      ? new URL(env.CF_ACCESS_JWKS_URL).origin
      : "");
  if (!team) {
    return {
      error: Response.json(
        { error: "CF_ACCESS_TEAM_DOMAIN not configured" },
        { status: 500 },
      ),
    };
  }

  const audiences = env.CF_ACCESS_AUD.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const JWKS = createRemoteJWKSet(
      new URL(`${team}/cdn-cgi/access/certs`),
    );
    const { payload } = await jwtVerify(jwt, JWKS, {
      audience: audiences.length === 1 ? audiences[0] : audiences,
    });
    const email = payload.email as string | undefined;
    if (!email) {
      return {
        error: Response.json({ error: "JWT missing email" }, { status: 401 }),
      };
    }
    return { identity: { email, public: false } };
  } catch {
    return {
      error: Response.json({ error: "invalid Access JWT" }, { status: 401 }),
    };
  }
}
