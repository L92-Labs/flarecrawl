import { forbidden, unauthorized } from "../errors";
import { hashesMatch, hashApiKey, keyPrefix, timingSafeEqual } from "../keys";
import type { AppEnv } from "../config";
import type { ApiKeyRecord } from "./types";

export function bearerToken(header: string | undefined | null): string {
  if (!header) return "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? "";
}

export async function authenticateApiKey(
  env: AppEnv,
  authorization: string | undefined | null,
): Promise<ApiKeyRecord> {
  const token = bearerToken(authorization);
  if (!token.startsWith("fc-")) {
    throw unauthorized("missing or invalid api key");
  }
  const prefix = keyPrefix(token);
  const rows = await env.DB.prepare(
    `SELECT id, prefix, key_hash, name, revoked_at
     FROM api_keys
     WHERE prefix = ? AND revoked_at IS NULL`,
  )
    .bind(prefix)
    .all<{
      id: string;
      prefix: string;
      key_hash: string;
      name: string | null;
      revoked_at: string | null;
    }>();

  for (const row of rows.results ?? []) {
    if (await hashesMatch(token, row.key_hash)) {
      return { id: row.id, prefix: row.prefix, name: row.name };
    }
  }
  throw unauthorized("missing or invalid api key");
}

export function requireAdmin(env: AppEnv, authorization: string | undefined | null): void {
  const expected = env.ADMIN_TOKEN ?? "";
  const token = bearerToken(authorization);
  if (!expected || !token || !timingSafeEqual(token, expected)) {
    throw forbidden("admin token required");
  }
}

export async function insertApiKey(
  env: AppEnv,
  raw: string,
  name: string | null,
): Promise<ApiKeyRecord> {
  const id = crypto.randomUUID();
  const prefix = keyPrefix(raw);
  const digest = await hashApiKey(raw);
  await env.DB.prepare(
    `INSERT INTO api_keys (id, prefix, key_hash, name, created_at)
     VALUES (?, ?, ?, ?, datetime('now'))`,
  )
    .bind(id, prefix, digest, name)
    .run();
  return { id, prefix, name };
}
