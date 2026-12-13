import type { Strategy } from "@flarecrawl/shared";
import { extractPage } from "../html";
import { assertPublicHttpUrl } from "../url-policy";
import type { RendererProvider, RenderRequest, RenderResult } from "./types";

type Page = {
  setExtraHTTPHeaders?: (headers: Record<string, string>) => Promise<void>;
  setRequestInterception?: (value: boolean) => Promise<void>;
  on?: (
    event: "request",
    handler: (request: {
      url: () => string;
      continue: () => Promise<void>;
      abort: (reason?: string) => Promise<void>;
    }) => void,
  ) => void;
  goto: (url: string, opts: { waitUntil: string; timeout: number }) => Promise<unknown>;
  content: () => Promise<string>;
  screenshot: (opts: { encoding: string; fullPage: boolean }) => Promise<string | Uint8Array>;
  waitForSelector?: (selector: string, opts?: { timeout: number }) => Promise<unknown>;
  click?: (selector: string) => Promise<void>;
  type?: (selector: string, text: string) => Promise<void>;
  keyboard?: { press: (key: string) => Promise<void> };
  evaluate?: (script: string) => Promise<unknown>;
};

type PuppeteerModule = {
  default: {
    launch: (binding: unknown) => Promise<{
      newPage: () => Promise<Page>;
      close: () => Promise<void>;
    }>;
  };
};

/**
 * Full Chromium via CDP / @cloudflare/puppeteer. Used for hard SPAs
 * when Quick Actions are not enough.
 */
export class CdpProvider implements RendererProvider {
  readonly name: Strategy = "browser";

  constructor(private readonly browserBinding: unknown) {}

  supports(): boolean {
    return this.browserBinding != null;
  }

  async render(req: RenderRequest): Promise<RenderResult> {
    const started = Date.now();
    const url = assertPublicHttpUrl(req.url).toString();
    const mod = (await import("@cloudflare/puppeteer")) as unknown as PuppeteerModule;
    const browser = await mod.default.launch(this.browserBinding);
    try {
      const page = await browser.newPage();
      if (page.setRequestInterception && page.on) {
        try {
          await page.setRequestInterception(true);
          page.on("request", (request) => {
            try {
              assertPublicHttpUrl(request.url());
              void request.continue();
            } catch {
              void request.abort("blockedbyclient");
            }
          });
        } catch {
          // Cloudflare puppeteer may not expose interception; initial URL is still checked.
        }
      }
      if (req.headers && page.setExtraHTTPHeaders) {
        await page.setExtraHTTPHeaders(req.headers);
      }
      await page.goto(url, {
        waitUntil: "networkidle2",
        timeout: req.timeoutMs ?? 30_000,
      });
      if (req.actions?.length) {
        await runActions(page, req.actions);
      }
      const html = await page.content();
      const extracted = await extractPage(html, url);
      let screenshot: string | undefined;
      if (req.formats.some((name) => name.startsWith("screenshot"))) {
        const raw = await page.screenshot({ encoding: "base64", fullPage: true });
        screenshot = typeof raw === "string" ? raw : undefined;
      }
      return {
        statusCode: 200,
        contentType: "text/html",
        html,
        markdown: extracted.markdown,
        links: extracted.links,
        screenshot,
        title: extracted.title,
        description: extracted.description,
        tier: "browser",
        trace: [{ tier: "browser", ok: true, durationMs: Date.now() - started }],
      };
    } finally {
      await browser.close();
    }
  }
}

async function runActions(page: Page, actions: NonNullable<RenderRequest["actions"]>): Promise<void> {
  for (const action of actions) {
    if (action.type === "wait") {
      if (action.selector && page.waitForSelector) {
        await page.waitForSelector(action.selector, { timeout: action.milliseconds ?? 5000 });
      } else {
        await new Promise((resolve) => setTimeout(resolve, action.milliseconds ?? 500));
      }
    } else if (action.type === "click" && action.selector && page.click) {
      await page.click(action.selector);
    } else if (action.type === "write" && action.selector && action.text && page.type) {
      await page.type(action.selector, action.text);
    } else if (action.type === "press" && action.key && page.keyboard) {
      await page.keyboard.press(action.key);
    } else if (action.type === "executeJavascript" && action.script && page.evaluate) {
      await page.evaluate(action.script);
    }
  }
}
