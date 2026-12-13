import type { Strategy } from "@flarecrawl/shared";
import { extractPage } from "../html";
import { assertPublicHttpUrl } from "../url-policy";
import {
  asBrowserBinding,
  envelopeResult,
  readQuickAction,
  type RendererProvider,
  type RenderRequest,
  type RenderResult,
} from "./types";

function asString(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value ?? "");
}

/**
 * Kitesurf via Browser Run Quick Actions (`browser=kitesurf`).
 * Isolated so a binding-shape change cannot leak into the router.
 */
export class KitesurfProvider implements RendererProvider {
  readonly name: Strategy = "kitesurf";

  constructor(private readonly browser: unknown) {}

  supports(): boolean {
    return asBrowserBinding(this.browser)?.quickAction != null;
  }

  async render(req: RenderRequest): Promise<RenderResult> {
    const started = Date.now();
    const url = assertPublicHttpUrl(req.url).toString();
    const binding = asBrowserBinding(this.browser);
    if (!binding?.quickAction) {
      throw new Error("kitesurf provider requires a Browser Run binding");
    }
    const action = req.formats.some((name) => name.startsWith("screenshot")) ? "snapshot" : "markdown";
    const response = await binding.quickAction(action, {
      url,
      browser: "kitesurf",
      gotoOptions: req.waitForMs
        ? { waitUntil: "networkidle2", timeout: req.waitForMs }
        : undefined,
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`kitesurf ${action} failed: ${response.status} ${detail}`);
    }
    const payload = envelopeResult(await readQuickAction(response));
    const markdown = action === "markdown" ? asString(payload) : undefined;
    const html = typeof payload === "object" && payload && "html" in payload
      ? asString((payload as { html: unknown }).html)
      : markdown ?? "";
    const extracted = await extractPage(html || `<p>${markdown ?? ""}</p>`, url);
    const screenshot =
      typeof payload === "object" && payload && "screenshot" in payload
        ? asString((payload as { screenshot: unknown }).screenshot)
        : undefined;
    return {
      statusCode: 200,
      contentType: "text/html",
      html: html || extracted.html,
      markdown: markdown ?? extracted.markdown,
      links: extracted.links,
      screenshot,
      title: extracted.title,
      description: extracted.description,
      tier: "kitesurf",
      trace: [{ tier: "kitesurf", ok: true, durationMs: Date.now() - started }],
    };
  }
}
