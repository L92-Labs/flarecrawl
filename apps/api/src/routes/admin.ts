import { Hono } from "hono";
import { insertApiKey, requireAdmin } from "../core/auth";
import { getOrCreatePlaygroundKey } from "../core/playground";
import { generateApiKey } from "../keys";
import { ensureExtractWasm, htmlToMarkdown, stripChrome } from "../html";
import type { AppContext } from "../middleware";

export const admin = new Hono<AppContext>();

admin.post("/keys", async (c) => {
  requireAdmin(c.env, c.req.header("authorization"));
  let name: string | null = null;
  try {
    const body = (await c.req.json()) as { name?: unknown };
    if (typeof body.name === "string" && body.name.trim()) name = body.name.trim();
  } catch {
    // empty body is fine
  }
  const key = generateApiKey();
  const record = await insertApiKey(c.env, key, name);
  return c.json({ success: true, id: record.id, prefix: record.prefix, key }, 201);
});

/** Mint or fetch the playground API key for an Access identity. */
admin.post("/playground-keys", async (c) => {
  requireAdmin(c.env, c.req.header("authorization"));
  const body = (await c.req.json()) as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!email || !email.includes("@")) {
    return c.json({ success: false, error: "email required" }, 400);
  }
  const result = await getOrCreatePlaygroundKey(c.env, email);
  return c.json({
    success: true,
    email: email.toLowerCase(),
    apiKeyId: result.apiKeyId,
    key: result.key,
    created: result.created,
  });
});

/**
 * Worker-side extract CPU bench (avoids Node WASM FFI overhead in local benches).
 * Body: { html: string, iterations?: number }
 */
admin.post("/bench/extract", async (c) => {
  requireAdmin(c.env, c.req.header("authorization"));
  const body = (await c.req.json()) as { html?: unknown; iterations?: unknown };
  const html = typeof body.html === "string" ? body.html : "";
  if (!html) return c.json({ success: false, error: "html required" }, 400);
  const iterations = Math.min(
    200,
    Math.max(1, typeof body.iterations === "number" ? body.iterations : 5),
  );

  await ensureExtractWasm();
  // Workers freeze Date.now / performance.now during pure CPU; yield so the clock ticks.
  const t0 = Date.now();
  let markdown = "";
  let bytes = 0;
  for (let i = 0; i < iterations; i++) {
    const main = await stripChrome(html);
    markdown = await htmlToMarkdown(main);
    bytes += main.length + markdown.length;
    if ((i + 1) % 5 === 0) await scheduler.wait(0);
  }
  const totalMs = Date.now() - t0;
  return c.json({
    success: true,
    iterations,
    totalMs,
    avgMs: Number((totalMs / iterations).toFixed(3)),
    markdownChars: markdown.length,
    htmlChars: html.length,
    touchedChars: bytes,
  });
});
