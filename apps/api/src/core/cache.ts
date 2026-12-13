import type { AppEnv } from "../config";

export async function cacheGet(env: AppEnv, key: string, maxAgeMs?: number): Promise<string | null> {
  const raw = await env.CACHE.get(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { storedAt: number; value: string };
    if (maxAgeMs && Date.now() - parsed.storedAt > maxAgeMs) return null;
    return parsed.value;
  } catch {
    return raw;
  }
}

export async function cachePut(env: AppEnv, key: string, value: string, ttlSeconds = 86_400): Promise<void> {
  await env.CACHE.put(key, JSON.stringify({ storedAt: Date.now(), value }), {
    expirationTtl: Math.max(60, ttlSeconds),
  });
}

export async function hashKey(parts: string[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("|")));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
