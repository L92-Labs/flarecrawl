/**
 * Rust WASM HTML extraction for Flarecrawl.
 * Lazy-init pattern matches anydoc (Workers-safe WebAssembly.instantiate).
 */
import init, {
  extract_attributes as wasmExtractAttributes,
  extract_branding as wasmExtractBranding,
  extract_highlights as wasmExtractHighlights,
  extract_images as wasmExtractImages,
  extract_links as wasmExtractLinks,
  extract_menu as wasmExtractMenu,
  extract_page as wasmExtractPage,
  extract_page_metadata as wasmExtractPageMetadata,
  extract_product as wasmExtractProduct,
  filter_tags as wasmFilterTags,
  html_to_markdown as wasmHtmlToMarkdown,
  redact_pii as wasmRedactPii,
  simple_diff as wasmSimpleDiff,
  strip_base64_images as wasmStripBase64Images,
  strip_boilerplate as wasmStripBoilerplate,
  strip_chrome as wasmStripChrome,
  summarize_markdown as wasmSummarizeMarkdown,
} from "@flarecrawl/extract-wasm";
import wasm from "@flarecrawl/extract-wasm/flarecrawl_extract_wasm_bg.wasm";

export type PageExtract = {
  title: string | null;
  description: string | null;
  markdown: string;
  html: string;
  links: string[];
  images: string[];
  branding: Record<string, unknown>;
  textLength: number;
  looksLikeSpa: boolean;
};

let loading: Promise<void> | undefined;

export async function ensureExtractWasm(): Promise<void> {
  loading ??= init({ module_or_path: wasm }).then(() => undefined);
  await loading;
}

export async function htmlToMarkdown(html: string): Promise<string> {
  await ensureExtractWasm();
  return wasmHtmlToMarkdown(html);
}

export async function extractLinks(html: string, baseUrl: string): Promise<string[]> {
  await ensureExtractWasm();
  return wasmExtractLinks(html, baseUrl) as string[];
}

export async function extractImages(html: string, baseUrl: string): Promise<string[]> {
  await ensureExtractWasm();
  return wasmExtractImages(html, baseUrl) as string[];
}

export async function extractBranding(html: string): Promise<Record<string, unknown>> {
  await ensureExtractWasm();
  return wasmExtractBranding(html) as Record<string, unknown>;
}

export async function extractProduct(html: string): Promise<Record<string, unknown> | null> {
  await ensureExtractWasm();
  const value = wasmExtractProduct(html);
  return value == null ? null : (value as Record<string, unknown>);
}

export async function extractMenu(
  html: string,
  baseUrl: string,
): Promise<Record<string, unknown> | null> {
  await ensureExtractWasm();
  const value = wasmExtractMenu(html, baseUrl);
  return value == null ? null : (value as Record<string, unknown>);
}

export async function extractHighlights(
  markdown: string,
  query?: string,
  limit = 4,
): Promise<string | null> {
  await ensureExtractWasm();
  return wasmExtractHighlights(markdown, query ?? null, limit) ?? null;
}

export async function extractPageMetadata(
  html: string,
  baseUrl: string,
): Promise<{
  language: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  ogUrl: string | null;
  favicon: string | null;
}> {
  await ensureExtractWasm();
  return wasmExtractPageMetadata(html, baseUrl) as {
    language: string | null;
    ogTitle: string | null;
    ogDescription: string | null;
    ogImage: string | null;
    ogUrl: string | null;
    favicon: string | null;
  };
}

export async function stripBoilerplate(html: string): Promise<string> {
  await ensureExtractWasm();
  return wasmStripBoilerplate(html);
}

export async function redactPii(text: string): Promise<string> {
  await ensureExtractWasm();
  return wasmRedactPii(text);
}

export async function stripChrome(html: string): Promise<string> {
  await ensureExtractWasm();
  return wasmStripChrome(html);
}

export async function filterTags(
  html: string,
  include?: string[],
  exclude?: string[],
): Promise<string> {
  await ensureExtractWasm();
  return wasmFilterTags(html, include ?? [], exclude ?? []);
}

export async function stripBase64Images(html: string): Promise<string> {
  await ensureExtractWasm();
  return wasmStripBase64Images(html);
}

export async function extractAttributes(
  html: string,
  selectors: Array<{ selector: string; attribute: string }>,
): Promise<Record<string, string[]>> {
  await ensureExtractWasm();
  const pairs = selectors.map((s) => [s.selector, s.attribute]);
  return wasmExtractAttributes(html, pairs) as Record<string, string[]>;
}

export async function summarizeMarkdown(markdown: string, max = 800): Promise<string> {
  await ensureExtractWasm();
  return wasmSummarizeMarkdown(markdown, max);
}

export async function simpleDiff(
  previous: string,
  next: string,
): Promise<{ changeStatus: string; diff: string }> {
  await ensureExtractWasm();
  return wasmSimpleDiff(previous, next) as { changeStatus: string; diff: string };
}

export async function extractPage(html: string, baseUrl: string): Promise<PageExtract> {
  await ensureExtractWasm();
  return wasmExtractPage(html, baseUrl) as PageExtract;
}

export function contentScore(extract: PageExtract, statusCode: number): number {
  if (statusCode >= 400) return 0;
  if (extract.looksLikeSpa) return 0.15;
  if (extract.textLength < 40) return 0.2;
  if (extract.textLength < 200) return 0.55;
  return 0.9;
}
