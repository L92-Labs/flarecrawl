import type { WebhookConfig } from "@flarecrawl/shared";
import type { NormalizedWebhook } from "./types";
import { assertPublicHttpUrl, UrlPolicyError } from "../url-policy";

const BLOCKED_HEADER = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "te",
  "trailer",
  "upgrade",
  "cookie",
  "set-cookie",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "forwarded",
]);

export function normalizeWebhook(input?: WebhookConfig): NormalizedWebhook | null {
  if (!input) return null;
  const raw = typeof input === "string" ? { url: input } : input;
  const url = assertPublicHttpUrl(raw.url);
  return {
    url: url.toString(),
    headers: sanitizeWebhookHeaders(raw.headers),
    metadata: raw.metadata,
    events: raw.events,
  };
}

export async function emitWebhook(
  webhook: NormalizedWebhook | null,
  event: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch.bind(globalThis),
): Promise<void> {
  if (!webhook) return;
  if (webhook.events?.length && !webhook.events.includes(event) && !webhook.events.includes("*")) {
    return;
  }
  let url: string;
  try {
    url = assertPublicHttpUrl(webhook.url).toString();
  } catch (error) {
    if (error instanceof UrlPolicyError) return;
    throw error;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    await fetchImpl(url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        ...sanitizeWebhookHeaders(webhook.headers),
      },
      body: JSON.stringify({
        type: event,
        timestamp: new Date().toISOString(),
        metadata: webhook.metadata ?? {},
        ...payload,
      }),
      signal: controller.signal,
    });
  } catch {
    // webhooks are best-effort
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeWebhookHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
  if (!headers) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (BLOCKED_HEADER.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}
