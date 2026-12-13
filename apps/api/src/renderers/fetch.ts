import type { Strategy } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { documentToMarkdownSmart } from "../core/document";
import {
  filenameFromUrl,
  MAX_DOCUMENT_BYTES,
  shouldConvertDocument,
  wrapMarkdownHtml,
} from "../core/document-kind";
import { isImageBytes, isImageMime } from "../core/ocr";
import { badRequest } from "../errors";
import { extractPage } from "../html";
import { fetchPublicHttp } from "../url-policy";
import type { RendererProvider, RenderRequest, RenderResult } from "./types";

export type FetchImpl = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export class FetchProvider implements RendererProvider {
  readonly name: Strategy = "fetch";

  constructor(
    private readonly env: AppEnv,
    private readonly fetchImpl: FetchImpl = fetch.bind(globalThis),
  ) {}

  supports(req: RenderRequest): boolean {
    return !req.formats.some((name) => name.startsWith("screenshot")) && !req.actions?.length;
  }

  async render(req: RenderRequest): Promise<RenderResult> {
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), req.timeoutMs ?? 15_000);
    try {
      const { response, url } = await fetchPublicHttp(
        req.url,
        {
          method: "GET",
          headers: {
            "user-agent": "Flarecrawl/0.1 (+https://github.com/L92-Labs/flarecrawl)",
            accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,image/*;q=0.8,*/*;q=0.7",
            ...req.headers,
          },
          signal: controller.signal,
        },
        this.fetchImpl,
      );
      const contentType = response.headers.get("content-type");
      const lengthHeader = Number(response.headers.get("content-length") ?? 0);
      if (lengthHeader > MAX_DOCUMENT_BYTES) {
        throw badRequest("document exceeds 20MB parse limit");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      const filename = filenameFromUrl(url.toString());
      if (
        shouldConvertDocument(bytes, contentType, filename) ||
        isImageMime(contentType) ||
        isImageBytes(bytes)
      ) {
        const converted = await documentToMarkdownSmart(this.env, bytes, {
          filename,
          mime: contentType,
          parsers: req.parsers,
        });
        const html = wrapMarkdownHtml(converted.markdown, filename);
        return {
          statusCode: response.status,
          contentType,
          html,
          markdown: converted.markdown,
          links: [],
          title: filename,
          description: null,
          nativeMarkdown: true,
          tier: "fetch",
          trace: [
            {
              tier: "fetch",
              ok: response.ok,
              durationMs: Date.now() - started,
              reason: converted.usedOcr ? "ocr" : "anydoc",
            },
          ],
        };
      }
      const html = new TextDecoder().decode(bytes);
      const extracted = await extractPage(html, url.toString());
      const json = req.jsonOptions
        ? {
            title: extracted.title,
            description: extracted.description,
            links: extracted.links,
            markdown: extracted.markdown,
          }
        : undefined;
      return {
        statusCode: response.status,
        contentType,
        html,
        markdown: extracted.markdown,
        links: extracted.links,
        json,
        title: extracted.title,
        description: extracted.description,
        tier: "fetch",
        trace: [
          {
            tier: "fetch",
            ok: response.ok,
            durationMs: Date.now() - started,
          },
        ],
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
