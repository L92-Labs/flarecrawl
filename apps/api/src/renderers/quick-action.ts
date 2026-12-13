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

/** Chromium Browser Run Quick Actions. */
export class QuickActionProvider implements RendererProvider {
  readonly name: Strategy = "browser";

  constructor(private readonly browser: unknown) {}

  supports(): boolean {
    return asBrowserBinding(this.browser)?.quickAction != null;
  }

  async render(req: RenderRequest): Promise<RenderResult> {
    const started = Date.now();
    const url = assertPublicHttpUrl(req.url).toString();
    const binding = asBrowserBinding(this.browser);
    if (!binding?.quickAction) {
      throw new Error("quick action provider requires a Browser Run binding");
    }
    const wantsJson = Boolean(req.jsonOptions);
    const action = wantsJson
      ? "json"
      : req.formats.some((name) => name.startsWith("screenshot"))
        ? "snapshot"
        : "markdown";
    const options: Record<string, unknown> = {
      url,
      gotoOptions: req.waitForMs
        ? { waitUntil: "networkidle2", timeout: req.waitForMs }
        : undefined,
    };
    if (wantsJson) {
      options.prompt = req.jsonOptions?.prompt ?? "Extract the main structured data";
      if (req.jsonOptions?.schema) options.response_format = req.jsonOptions.schema;
    }
    const response = await binding.quickAction(action, options);
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`browser ${action} failed: ${response.status} ${detail}`);
    }
    const payload = envelopeResult(await readQuickAction(response));
    const markdown = action === "markdown" ? asString(payload) : undefined;
    const html =
      typeof payload === "object" && payload && "html" in payload
        ? asString((payload as { html: unknown }).html)
        : markdown ?? "";
    const extracted = await extractPage(html || `<p>${markdown ?? ""}</p>`, url);
    const screenshot =
      typeof payload === "object" && payload && "screenshot" in payload
        ? asString((payload as { screenshot: unknown }).screenshot)
        : undefined;
    const json = wantsJson ? payload : undefined;
    return {
      statusCode: 200,
      contentType: "text/html",
      html: html || extracted.html,
      markdown: markdown ?? extracted.markdown,
      links: extracted.links,
      screenshot,
      json,
      title: extracted.title,
      description: extracted.description,
      tier: "browser",
      trace: [{ tier: "browser", ok: true, durationMs: Date.now() - started }],
    };
  }
}
