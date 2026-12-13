import { formatNames, type ParseRequest, type ScrapeData } from "@flarecrawl/shared";
import type { AppEnv } from "../config";
import { htmlToMarkdown } from "../html";
import { scrapeUrl } from "./scrape";
import { badRequest } from "../errors";
import { documentToMarkdownSmart } from "./document";
import {
  escapeHtml,
  hintFromFilename,
  hintFromMime,
  shouldConvertDocument,
  wrapMarkdownHtml,
} from "./document-kind";
import { isImageBytes, isImageMime } from "./ocr";

export async function parseDocument(
  env: AppEnv,
  input: ParseRequest,
): Promise<{ success: true; data: ScrapeData; warning?: string }> {
  if (input.url) {
    const data = await scrapeUrl(env, {
      url: input.url,
      formats: input.formats ?? ["markdown", "metadata"],
      strategy: input.strategy,
      parsers: input.parsers,
    });
    return { success: true, data, warning: data.warning };
  }
  if (!input.file?.data) {
    throw badRequest("parse requires url or file.data");
  }
  const decoded = decodeData(input.file.data);
  const mime = input.file.mimeType ?? decoded.dataMime ?? "text/plain";
  const filename = input.file.filename ?? "file://upload";
  const names = formatNames(input.formats);
  if (
    shouldConvertDocument(decoded.bytes, mime, filename) ||
    isImageMime(mime) ||
    isImageBytes(decoded.bytes)
  ) {
    const converted = await documentToMarkdownSmart(env, decoded.bytes, {
      filename,
      mime,
      parsers: input.parsers,
    });
    const html = wrapMarkdownHtml(converted.markdown, filename);
    const format = hintFromMime(mime) ?? hintFromFilename(filename) ?? (isImageMime(mime) ? "png" : "pdf");
    const warnings: string[] = [];
    if (converted.usedOcr) warnings.push("markdown produced via Workers AI OCR");
    if (converted.ocrTruncated) warnings.push(`OCR truncated to ${converted.ocrPages} pages`);
    return {
      success: true,
      data: scrapePayload({
        names,
        markdown: converted.markdown,
        html,
        title: input.file.filename ?? null,
        sourceURL: filename,
        contentType: mime.includes("/") ? mime : `application/${format}`,
        warning: warnings.length ? warnings.join("; ") : undefined,
      }),
      warning: warnings.length ? warnings.join("; ") : undefined,
    };
  }
  const decodedText = new TextDecoder().decode(decoded.bytes);
  const html = mime.includes("html") ? decodedText : `<pre>${escapeHtml(decodedText)}</pre>`;
  const markdown = await htmlToMarkdown(html);
  return {
    success: true,
    data: scrapePayload({
      names,
      markdown,
      html,
      title: input.file.filename ?? null,
      sourceURL: filename,
      contentType: mime,
    }),
  };
}

function scrapePayload(opts: {
  names: string[];
  markdown: string;
  html: string;
  title: string | null;
  sourceURL: string;
  contentType: string;
  warning?: string;
}): ScrapeData {
  const data: ScrapeData = {
    metadata: {
      title: opts.title,
      description: null,
      sourceURL: opts.sourceURL,
      statusCode: 200,
      contentType: opts.contentType,
    },
  };
  if (opts.names.includes("markdown")) data.markdown = opts.markdown;
  if (opts.names.includes("html") || opts.names.includes("rawHtml")) data.html = opts.html;
  if (opts.warning) data.warning = opts.warning;
  return data;
}

function decodeData(raw: string): { bytes: Uint8Array; dataMime?: string } {
  if (raw.startsWith("data:")) {
    const comma = raw.indexOf(",");
    if (comma < 0) throw badRequest("invalid data url");
    const header = raw.slice(5, comma);
    const dataMime = header.split(";", 1)[0]?.trim() || undefined;
    return { bytes: base64ToBytes(raw.slice(comma + 1)), dataMime };
  }
  return { bytes: base64ToBytes(raw) };
}

function base64ToBytes(payload: string): Uint8Array {
  const bin = atob(payload);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
