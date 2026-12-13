import type { AppEnv } from "../config";
import { insertApiKey } from "./auth";
import { generateApiKey } from "../keys";

const ENC_PREFIX = "v1:";

async function wrapKeyMaterial(env: AppEnv): Promise<CryptoKey> {
  const secret = env.PLAYGROUND_WRAP_KEY || env.ADMIN_TOKEN || "local-dev-wrap";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encryptKey(env: AppEnv, raw: string): Promise<string> {
  const key = await wrapKeyMaterial(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(raw),
  );
  const packed = new Uint8Array(iv.length + cipher.byteLength);
  packed.set(iv, 0);
  packed.set(new Uint8Array(cipher), iv.length);
  return ENC_PREFIX + btoa(String.fromCharCode(...packed));
}

async function decryptKey(env: AppEnv, blob: string): Promise<string> {
  if (!blob.startsWith(ENC_PREFIX)) {
    // Legacy/plain (should not ship) — treat as raw.
    return blob;
  }
  const raw = Uint8Array.from(atob(blob.slice(ENC_PREFIX.length)), (c) =>
    c.charCodeAt(0),
  );
  const iv = raw.slice(0, 12);
  const data = raw.slice(12);
  const key = await wrapKeyMaterial(env);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

/** Get or mint a playground API key for an Access email. */
export async function getOrCreatePlaygroundKey(
  env: AppEnv,
  email: string,
): Promise<{ key: string; apiKeyId: string; created: boolean }> {
  const normalized = email.trim().toLowerCase();
  const existing = await env.DB.prepare(
    `SELECT api_key_id, key_ciphertext FROM playground_keys WHERE email = ?`,
  )
    .bind(normalized)
    .first<{ api_key_id: string; key_ciphertext: string }>();

  if (existing) {
    const key = await decryptKey(env, existing.key_ciphertext);
    return { key, apiKeyId: existing.api_key_id, created: false };
  }

  const key = generateApiKey();
  const record = await insertApiKey(env, key, `playground:${normalized}`);
  const ciphertext = await encryptKey(env, key);
  await env.DB.prepare(
    `INSERT INTO playground_keys (email, api_key_id, key_ciphertext, created_at)
     VALUES (?, ?, ?, datetime('now'))`,
  )
    .bind(normalized, record.id, ciphertext)
    .run();
  return { key, apiKeyId: record.id, created: true };
}
