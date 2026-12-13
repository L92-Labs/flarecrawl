/**
 * Firecrawl anydoc WASM: PDF and office bytes → GFM markdown.
 *
 * wasm-pack's `init()` uses `WebAssembly.instantiate` (Workers-safe).
 * `initSync` uses `new WebAssembly.Instance`, which we avoid.
 * Do not call `init()` with no args — that `fetch`es via `import.meta.url`.
 */
import init, {
  formatFromBytes,
  formatFromPath,
  toMarkdownBytes,
  type Format,
} from "@firecrawl/anydoc-wasm";
import wasm from "@firecrawl/anydoc-wasm/anydoc_wasm_bg.wasm";
import { badRequest, HTTPError } from "../errors";
import {
  hintFromFilename,
  hintFromMagic,
  hintFromMime,
  MAX_DOCUMENT_BYTES,
  type AnydocFormat,
} from "./document-kind";

let loading: Promise<void> | undefined;

async function ensureAnydoc(): Promise<void> {
  loading ??= init({ module_or_path: wasm }).then(() => undefined);
  await loading;
}

export async function documentToMarkdown(
  bytes: Uint8Array,
  filename?: string | null,
  mime?: string | null,
): Promise<string> {
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) {
    throw badRequest("document exceeds 20MB parse limit");
  }
  await ensureAnydoc();
  const format = resolveFormat(bytes, filename, mime);
  try {
    return format ? toMarkdownBytes(bytes, format) : toMarkdownBytes(bytes);
  } catch (error) {
    throw mapConvertError(error);
  }
}

function resolveFormat(
  bytes: Uint8Array,
  filename?: string | null,
  mime?: string | null,
): Format | undefined {
  const detected = formatFromBytes(bytes);
  if (detected) return detected;
  if (filename) {
    const fromPath = formatFromPath(filename);
    if (fromPath) return fromPath;
  }
  return hintFromMime(mime) ?? hintFromFilename(filename) ?? hintFromMagic(bytes);
}

function mapConvertError(error: unknown): HTTPError {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code: unknown }).code)
      : undefined;
  switch (code) {
    case "encrypted":
      return badRequest("document is encrypted or password-protected");
    case "unsupported":
      return badRequest(
        "unsupported or image-only document; try parsers mode=ocr for Workers AI OCR",
      );
    case "malformed":
      return badRequest("document is malformed");
    case "resourceLimit":
      return badRequest("document exceeded parser safety limits");
    case "missingPart":
      return badRequest("document is missing a required part");
    default:
      return badRequest("document conversion failed");
  }
}

export type { AnydocFormat };
