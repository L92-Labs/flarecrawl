/**
 * HTML → markdown / metadata / links. Pure functions, no Worker bindings.
 * Intentionally small: good enough for fetch-tier pages and for scoring
 * whether a renderer should escalate.
 */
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

const SCRIPT_RE = /<script[\s\S]*?<\/script>/gi;
const STYLE_RE = /<style[\s\S]*?<\/style>/gi;
const COMMENT_RE = /<!--[\s\S]*?-->/g;
const TAG_RE = /<\/?([a-zA-Z0-9]+)([^>]*)>/g;
const ATTR_RE = /([a-zA-Z0-9:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function collapseWs(value: string): string {
  return value.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function matchAttr(attrs: string, name: string): string | null {
  ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_RE.exec(attrs))) {
    if (match[1].toLowerCase() === name) {
      return match[3] ?? match[4] ?? match[5] ?? null;
    }
  }
  return null;
}

function headingPrefix(tag: string): string | null {
  const n = Number(tag[1]);
  if (tag[0] !== "h" || n < 1 || n > 6) return null;
  return `${"#".repeat(n)} `;
}

export function extractLinks(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /<a\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const href = matchAttr(match[1] ?? "", "href");
    if (!href || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("#")) {
      continue;
    }
    try {
      const resolved = new URL(href, baseUrl).toString();
      if (!seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    } catch {
      // skip invalid href
    }
  }
  return out;
}

export function htmlToMarkdown(html: string): string {
  const cleaned = html.replace(SCRIPT_RE, "").replace(STYLE_RE, "").replace(COMMENT_RE, "");
  const chunks: string[] = [];
  let last = 0;
  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(cleaned))) {
    chunks.push(cleaned.slice(last, match.index));
    const tag = match[1].toLowerCase();
    const closing = match[0].startsWith("</");
    const heading = headingPrefix(tag);
    if (heading && !closing) chunks.push(`\n${heading}`);
    else if (tag === "p" || tag === "div" || tag === "br" || tag === "li" || tag === "tr") chunks.push("\n");
    else if (tag === "a" && !closing) {
      const href = matchAttr(match[2] ?? "", "href");
      if (href) chunks.push("[");
    } else if (tag === "a" && closing) {
      chunks.push("]");
    }
    last = match.index + match[0].length;
  }
  chunks.push(cleaned.slice(last));
  return collapseWs(decodeEntities(chunks.join("")));
}

export function extractImages(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /<img\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const src = matchAttr(match[1] ?? "", "src") ?? matchAttr(match[1] ?? "", "data-src");
    if (!src || src.startsWith("data:")) continue;
    try {
      const resolved = new URL(src, baseUrl).toString();
      if (!seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    } catch {
      // skip
    }
  }
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  if (og?.[1]) {
    try {
      const resolved = new URL(og[1], baseUrl).toString();
      if (!seen.has(resolved)) out.unshift(resolved);
    } catch {
      // skip
    }
  }
  return out;
}

export function extractBranding(html: string): Record<string, unknown> {
  const theme = html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i);
  const ogColor = html.match(/<meta[^>]+name=["']msapplication-TileColor["'][^>]+content=["']([^"']+)["']/i);
  const font = html.match(/font-family:\s*([^;}{]+)/i);
  const colors = [...html.matchAll(/#([0-9a-fA-F]{6})\b/g)].slice(0, 8).map((m) => `#${m[1]}`);
  return {
    colorScheme: theme?.[1] ?? ogColor?.[1] ?? null,
    palette: [...new Set(colors)],
    fonts: font ? [font[1].replace(/['"]/g, "").trim()] : [],
  };
}

export function extractProduct(html: string): Record<string, unknown> | null {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block[1] ?? "") as unknown;
      const list = jsonLdItems(parsed);
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const type = rec["@type"];
        const types = Array.isArray(type) ? type.map(String) : [String(type ?? "")];
        if (!types.includes("Product")) continue;
        const brand = rec.brand;
        return {
          name: rec.name ?? null,
          description: rec.description ?? null,
          sku: rec.sku ?? null,
          brand:
            brand && typeof brand === "object" && brand && "name" in brand
              ? (brand as { name: unknown }).name
              : (brand ?? null),
          image: rec.image ?? null,
          offers: rec.offers ?? null,
        };
      }
    } catch {
      // skip malformed JSON-LD
    }
  }
  const name = metaContent(html, "og:title") ?? metaContent(html, "twitter:title");
  const price = metaContent(html, "product:price:amount") ?? metaContent(html, "og:price:amount");
  if (!name && !price) return null;
  return { name, price, currency: metaContent(html, "product:price:currency"), image: metaContent(html, "og:image") };
}

export function extractMenu(html: string, baseUrl: string): Record<string, unknown> | null {
  const nav = html.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/i)?.[1];
  if (!nav) return null;
  const items = extractLinks(nav, baseUrl).slice(0, 40);
  return items.length ? { items } : null;
}

export function extractHighlights(markdown: string, query?: string, limit = 4): string | null {
  const hay = markdown.replace(/\s+/g, " ").trim();
  if (!hay) return null;
  if (!query?.trim()) return hay.slice(0, 600);
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
  const sentences = hay.split(/(?<=[.!?])\s+/);
  const scored = sentences
    .map((sentence) => {
      const lower = sentence.toLowerCase();
      const score = terms.reduce((sum, term) => sum + (lower.includes(term) ? 1 : 0), 0);
      return { sentence, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => row.sentence.trim());
  return scored.length ? scored.join(" ") : hay.slice(0, 400);
}

export function extractPageMetadata(
  html: string,
  baseUrl: string,
): {
  language: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  ogUrl: string | null;
  favicon: string | null;
} {
  const lang = html.match(/<html[^>]+lang=["']([^"']+)["']/i)?.[1] ?? null;
  const icon = html.match(/<link[^>]+rel=["'](?:shortcut icon|icon)["'][^>]+href=["']([^"']+)["']/i)?.[1];
  let favicon: string | null = null;
  if (icon) {
    try {
      favicon = new URL(icon, baseUrl).toString();
    } catch {
      favicon = icon;
    }
  }
  return {
    language: lang,
    ogTitle: metaContent(html, "og:title"),
    ogDescription: metaContent(html, "og:description"),
    ogImage: metaContent(html, "og:image"),
    ogUrl: metaContent(html, "og:url"),
    favicon,
  };
}

export function stripBoilerplate(html: string): string {
  return html
    .replace(/<(nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, "")
    .replace(/id=["'][^"']*(cookie|consent|newsletter|share|comment)[^"']*["'][\s\S]*?<\/\w+>/gi, "");
}

export function redactPii(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL]")
    .replace(/\b\+?\d[\d\s().-]{8,}\d\b/g, "[PHONE]");
}

function metaContent(html: string, property: string): string | null {
  const prop = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match =
    html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i")) ??
    html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, "i"));
  return match?.[1] ?? null;
}

function jsonLdItems(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object" && "@graph" in parsed) {
    const graph = (parsed as { "@graph": unknown })["@graph"];
    return Array.isArray(graph) ? graph : [graph];
  }
  return [parsed];
}

export function stripChrome(html: string): string {
  const article =
    html.match(/<article\b[^>]*>[\s\S]*?<\/article>/i)?.[0] ??
    html.match(/<main\b[^>]*>[\s\S]*?<\/main>/i)?.[0] ??
    html.match(/<(?:div|section)[^>]*(?:id|class)=["'][^"']*(?:content|post|article|entry)[^"']*["'][^>]*>[\s\S]*?<\/(?:div|section)>/i)?.[0];
  const base = article ?? html;
  return base.replace(
    /<(nav|footer|header|aside|form|script|style|noscript)[\s\S]*?<\/\1>/gi,
    "",
  );
}

/** Minimal CSS matcher for unit-test fallback (class / id / tag). */
function cssMatches(openTag: string, selector: string): boolean {
  const sel = selector.trim();
  if (!sel) return false;
  const tagMatch = openTag.match(/^<\s*([a-zA-Z0-9-]+)/i);
  const tag = tagMatch?.[1]?.toLowerCase() ?? "";
  const classAttr = matchAttr(openTag.slice(1, -1), "class") ?? "";
  const idAttr = matchAttr(openTag.slice(1, -1), "id") ?? "";
  const classes = new Set(classAttr.split(/\s+/).filter(Boolean));

  if (sel.startsWith(".")) return classes.has(sel.slice(1));
  if (sel.startsWith("#")) return idAttr === sel.slice(1);

  const m = sel.match(/^([a-zA-Z0-9-]+)(?:\.([a-zA-Z0-9_-]+)|#([a-zA-Z0-9_-]+))?$/);
  if (!m) return tag === sel.toLowerCase();
  if (m[1]!.toLowerCase() !== tag) return false;
  if (m[2]) return classes.has(m[2]);
  if (m[3]) return idAttr === m[3];
  return true;
}

function iterElements(html: string): Array<{ open: string; full: string }> {
  const out: Array<{ open: string; full: string }> = [];
  const re = /<\s*([a-zA-Z0-9-]+)(\s[^>]*)?>([\s\S]*?)<\/\s*\1\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    out.push({ open: match[0].slice(0, match[0].indexOf(">") + 1), full: match[0] });
  }
  return out;
}

export function filterTags(html: string, include?: string[], exclude?: string[]): string {
  let out = html;
  if (include?.length) {
    const parts: string[] = [];
    for (const el of iterElements(out)) {
      if (include.some((sel) => cssMatches(el.open, sel))) parts.push(el.full);
    }
    if (parts.length) out = parts.join("\n");
  }
  if (exclude?.length) {
    for (const el of [...iterElements(out)].sort((a, b) => b.full.length - a.full.length)) {
      if (exclude.some((sel) => cssMatches(el.open, sel))) {
        out = out.replace(el.full, "");
      }
    }
  }
  return out;
}

export function stripBase64Images(html: string): string {
  return html.replace(/src=["']data:image\/[^"']+["']/gi, 'src=""');
}

export function extractAttributes(
  html: string,
  selectors: Array<{ selector: string; attribute: string }>,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const opens = html.match(/<[a-zA-Z0-9-]+(\s[^>]*)?>/g) ?? [];
  for (const { selector, attribute } of selectors) {
    const values: string[] = [];
    for (const open of opens) {
      if (!cssMatches(open, selector)) continue;
      const value = matchAttr(open.slice(1, -1), attribute);
      if (value) values.push(value);
    }
    out[`${selector}@${attribute}`] = values;
  }
  return out;
}

export function summarizeMarkdown(markdown: string, max = 800): string {
  const text = markdown.replace(/^#+\s+/gm, "").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trim()}…`;
}

export function simpleDiff(previous: string, next: string): { changeStatus: string; diff: string } {
  if (previous === next) return { changeStatus: "unchanged", diff: "" };
  const prevLines = previous.split("\n");
  const nextLines = next.split("\n");
  const removed = prevLines.filter((line) => !nextLines.includes(line)).slice(0, 40);
  const added = nextLines.filter((line) => !prevLines.includes(line)).slice(0, 40);
  return {
    changeStatus: "changed",
    diff: [
      ...removed.map((line) => `- ${line}`),
      ...added.map((line) => `+ ${line}`),
    ].join("\n"),
  };
}

export function extractPage(html: string, baseUrl: string): PageExtract {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const title = titleMatch ? collapseWs(decodeEntities(titleMatch[1])) : null;
  const description = descMatch ? collapseWs(decodeEntities(descMatch[1])) : null;
  const markdown = htmlToMarkdown(html);
  const links = extractLinks(html, baseUrl);
  const looksLikeSpa =
    markdown.length < 80 &&
    (/id=["'](app|root|__next)["']/i.test(html) || /<noscript>/i.test(html));
  return {
    title,
    description,
    markdown,
    html,
    links,
    images: extractImages(html, baseUrl),
    branding: extractBranding(html),
    textLength: markdown.length,
    looksLikeSpa,
  };
}

/** 0–1 score used by auto strategy to decide whether to escalate. */
export function contentScore(extract: PageExtract, statusCode: number): number {
  if (statusCode >= 400) return 0;
  if (extract.looksLikeSpa) return 0.15;
  if (extract.textLength < 40) return 0.2;
  if (extract.textLength < 200) return 0.55;
  return 0.9;
}

