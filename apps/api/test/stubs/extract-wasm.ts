import * as fb from "../../src/html-fallback";

export default async function init(): Promise<void> {
  return undefined;
}

export function html_to_markdown(html: string): string {
  return fb.htmlToMarkdown(html);
}

export function extract_page(html: string, base_url: string) {
  return fb.extractPage(html, base_url);
}

export function extract_links(html: string, base_url: string) {
  return fb.extractLinks(html, base_url);
}

export function extract_images(html: string, base_url: string) {
  return fb.extractImages(html, base_url);
}

export function extract_branding(html: string) {
  return fb.extractBranding(html);
}

export function extract_product(html: string) {
  return fb.extractProduct(html);
}

export function extract_menu(html: string, base_url: string) {
  return fb.extractMenu(html, base_url);
}

export function extract_highlights(
  markdown: string,
  query?: string | null,
  limit?: number | null,
): string | undefined {
  return fb.extractHighlights(markdown, query ?? undefined, limit ?? 4) ?? undefined;
}

export function extract_page_metadata(html: string, base_url: string) {
  return fb.extractPageMetadata(html, base_url);
}

export function strip_boilerplate(html: string): string {
  return fb.stripBoilerplate(html);
}

export function redact_pii(text: string): string {
  return fb.redactPii(text);
}

export function strip_chrome(html: string): string {
  return fb.stripChrome(html);
}

export function filter_tags(html: string, include: string[], exclude: string[]): string {
  return fb.filterTags(html, include, exclude);
}

export function strip_base64_images(html: string): string {
  return fb.stripBase64Images(html);
}

export function extract_attributes(html: string, selectors: [string, string][]) {
  return fb.extractAttributes(
    html,
    selectors.map(([selector, attribute]) => ({ selector, attribute })),
  );
}

export function summarize_markdown(markdown: string, max?: number | null): string {
  return fb.summarizeMarkdown(markdown, max ?? 800);
}

export function simple_diff(previous: string, next: string) {
  return fb.simpleDiff(previous, next);
}

export function content_score(text_length: number, looks_like_spa: boolean, status_code: number) {
  return fb.contentScore(
    {
      title: null,
      description: null,
      markdown: "",
      html: "",
      links: [],
      images: [],
      branding: {},
      textLength: text_length,
      looksLikeSpa: looks_like_spa,
    },
    status_code,
  );
}
