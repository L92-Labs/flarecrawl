/**
 * Workers AI vision OCR for images and (optionally) rasterized PDF pages.
 * Text-layer PDF/office stays on anydoc; this path is for scans / images.
 */
import type { AppEnv } from "../config";
import { badRequest, HTTPError, serviceUnavailable } from "../errors";

export const VISION_OCR_MODEL = "@cf/llava-hf/llava-1.5-7b-hf";
export const DEFAULT_OCR_MAX_PAGES = 5;

const OCR_PROMPT =
  "Extract all readable text from this image. Preserve reading order. Output plain text only, no commentary.";

export function isImageMime(mime?: string | null): boolean {
  if (!mime) return false;
  const base = mime.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return base.startsWith("image/") && !base.includes("svg");
}

export function isImageBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return true;
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return true;
  // WEBP (RIFF....WEBP)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  return false;
}

function mimeFromBytes(bytes: Uint8Array, fallback = "image/png"): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return "image/gif";
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return "image/webp";
  return fallback;
}

export async function ocrImage(
  env: AppEnv,
  bytes: Uint8Array,
  mime?: string | null,
): Promise<string> {
  if (!env.AI?.run) {
    throw serviceUnavailable("Workers AI is not bound; OCR is unavailable");
  }
  void mime;
  void mimeFromBytes;
  try {
    const response = await env.AI.run(VISION_OCR_MODEL, {
      prompt: OCR_PROMPT,
      image: Array.from(bytes),
      max_tokens: 2048,
    });
    const text = extractAiText(response).trim();
    if (!text) throw badRequest("OCR returned empty text");
    return text;
  } catch (error) {
    if (error instanceof HTTPError) throw error;
    throw badRequest("OCR failed");
  }
}

function extractAiText(response: unknown): string {
  if (typeof response === "string") return response;
  if (response && typeof response === "object") {
    const rec = response as Record<string, unknown>;
    if (typeof rec.response === "string") return rec.response;
    if (typeof rec.description === "string") return rec.description;
    if (typeof rec.text === "string") return rec.text;
  }
  return JSON.stringify(response ?? "");
}

export type OcrPdfResult = {
  markdown: string;
  pages: number;
  truncated: boolean;
};

/**
 * Rasterize PDF pages with pdf.js OffscreenCanvas, then vision-OCR each page.
 * Caps at maxPages to protect CPU/AI budget.
 */
export async function ocrPdf(
  env: AppEnv,
  bytes: Uint8Array,
  maxPages = DEFAULT_OCR_MAX_PAGES,
): Promise<OcrPdfResult> {
  if (!env.AI?.run) {
    throw serviceUnavailable("Workers AI is not bound; OCR is unavailable");
  }
  const pages = await rasterizePdfPages(bytes, maxPages);
  if (pages.length === 0) {
    throw badRequest("could not rasterize PDF for OCR");
  }
  const chunks: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const text = await ocrImage(env, pages[i], "image/png");
    chunks.push(`## Page ${i + 1}\n\n${text}`);
  }
  return {
    markdown: chunks.join("\n\n"),
    pages: pages.length,
    truncated: pages.length >= maxPages,
  };
}

async function rasterizePdfPages(bytes: Uint8Array, maxPages: number): Promise<Uint8Array[]> {
  // Dynamic import keeps unit tests light when OCR path is unused.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = bytes.slice();
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  const pdf = await loadingTask.promise;
  const count = Math.min(pdf.numPages, Math.max(1, maxPages));
  const out: Uint8Array[] = [];
  const CanvasCtor = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvasLike }).OffscreenCanvas;
  if (!CanvasCtor) {
    throw badRequest("OffscreenCanvas unavailable for PDF OCR on this runtime");
  }
  for (let pageNum = 1; pageNum <= count; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = new CanvasCtor(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw badRequest("OffscreenCanvas 2d unavailable for PDF OCR");
    await page.render({
      canvas: null,
      canvasContext: ctx as never,
      viewport,
    }).promise;
    const blob = await canvas.convertToBlob({ type: "image/png" });
    out.push(new Uint8Array(await blob.arrayBuffer()));
  }
  return out;
}

type OffscreenCanvasLike = {
  getContext: (id: "2d") => unknown;
  convertToBlob: (opts: { type: string }) => Promise<Blob>;
};

export function parserOcrOptions(
  parsers?: Array<string | Record<string, unknown>>,
): { wantsOcr: boolean; maxPages: number } {
  let wantsOcr = false;
  let maxPages = DEFAULT_OCR_MAX_PAGES;
  for (const parser of parsers ?? []) {
    if (typeof parser === "string") continue;
    if (parser.type === "pdf" && parser.mode === "ocr") {
      wantsOcr = true;
      if (typeof parser.maxPages === "number" && parser.maxPages > 0) {
        maxPages = Math.min(20, Math.floor(parser.maxPages));
      }
    }
  }
  return { wantsOcr, maxPages };
}
