/**
 * Document → markdown: anydoc text layer, Workers AI OCR for images / scans.
 */
import type { AppEnv } from "../config";
import { badRequest, HTTPError } from "../errors";
import { documentToMarkdown as anydocToMarkdown } from "./anydoc";
import {
  hintFromFilename,
  hintFromMagic,
  hintFromMime,
  isPdf,
  shouldConvertDocument,
} from "./document-kind";
import {
  isImageBytes,
  isImageMime,
  ocrImage,
  ocrPdf,
  parserOcrOptions,
} from "./ocr";

export type DocumentConvertResult = {
  markdown: string;
  usedOcr: boolean;
  ocrPages?: number;
  ocrTruncated?: boolean;
};

export async function documentToMarkdownSmart(
  env: AppEnv,
  bytes: Uint8Array,
  opts: {
    filename?: string | null;
    mime?: string | null;
    parsers?: Array<string | Record<string, unknown>>;
    forceOcr?: boolean;
  } = {},
): Promise<DocumentConvertResult> {
  const mime = opts.mime ?? null;
  const filename = opts.filename ?? null;
  const { wantsOcr, maxPages } = parserOcrOptions(opts.parsers);
  const forceOcr = Boolean(opts.forceOcr || wantsOcr);

  if (isImageMime(mime) || isImageBytes(bytes)) {
    const markdown = await ocrImage(env, bytes, mime);
    return { markdown, usedOcr: true, ocrPages: 1 };
  }

  const isDoc = shouldConvertDocument(bytes, mime, filename) || isPdf(bytes);
  if (!isDoc) {
    throw badRequest("unsupported document type for conversion");
  }

  let textLayer: string | null = null;
  let anydocError: HTTPError | null = null;
  try {
    textLayer = await anydocToMarkdown(bytes, filename, mime);
  } catch (error) {
    if (error instanceof HTTPError) anydocError = error;
    else throw error;
  }

  const textOk = (textLayer?.trim().length ?? 0) > 0;
  if (textOk && !forceOcr && textLayer) {
    return { markdown: textLayer, usedOcr: false };
  }

  const imageOnly =
    Boolean(anydocError?.message.includes("image-only")) ||
    Boolean(anydocError?.message.includes("unsupported"));
  const shouldOcr = forceOcr || (imageOnly && !textOk);
  const isPdfDoc =
    hintFromMime(mime) === "pdf" ||
    hintFromFilename(filename) === "pdf" ||
    hintFromMagic(bytes) === "pdf" ||
    isPdf(bytes);

  if (shouldOcr && isPdfDoc) {
    try {
      const ocr = await ocrPdf(env, bytes, maxPages);
      return {
        markdown: ocr.markdown,
        usedOcr: true,
        ocrPages: ocr.pages,
        ocrTruncated: ocr.truncated,
      };
    } catch (ocrErr) {
      if (textLayer && textOk) return { markdown: textLayer, usedOcr: false };
      if (ocrErr instanceof HTTPError) throw ocrErr;
      if (anydocError) throw anydocError;
      throw ocrErr;
    }
  }

  if (textLayer && textOk) return { markdown: textLayer, usedOcr: false };
  if (anydocError) throw anydocError;
  throw badRequest("document conversion failed");
}
