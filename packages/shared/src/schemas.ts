import { z } from "zod";

export const strategySchema = z.enum(["auto", "fetch", "kitesurf", "browser"]);
export type Strategy = z.infer<typeof strategySchema>;

export const formatNameSchema = z.enum([
  "markdown",
  "html",
  "rawHtml",
  "links",
  "screenshot",
  "screenshot@fullPage",
  "metadata",
  "json",
  "summary",
  "images",
  "branding",
  "changeTracking",
  "attributes",
  "product",
  "menu",
  "audio",
  "video",
  "question",
  "query",
  "highlights",
]);
export type FormatName = z.infer<typeof formatNameSchema>;
/** @deprecated use FormatName; kept so existing imports compile */
export const formatSchema = formatNameSchema;
export type Format = FormatName;

export const formatObjectSchema = z
  .object({
    type: formatNameSchema,
    prompt: z.string().min(1).max(10_000).optional(),
    question: z.string().min(1).max(10_000).optional(),
    schema: z.record(z.string(), z.unknown()).optional(),
    fullPage: z.boolean().optional(),
    quality: z.number().min(1).max(100).optional(),
    viewport: z
      .object({
        width: z.number().int().min(1).max(7680),
        height: z.number().int().min(1).max(4320),
      })
      .optional(),
    modes: z.array(z.string()).optional(),
    mode: z.enum(["fast", "auto", "ocr"]).optional(),
    maxPages: z.number().int().min(1).max(10_000).optional(),
    tag: z.string().max(80).optional(),
    selectors: z
      .array(z.object({ selector: z.string(), attribute: z.string() }))
      .optional(),
  })
  .passthrough();
export type FormatObject = z.infer<typeof formatObjectSchema>;

export const formatInputSchema = z.union([formatNameSchema, formatObjectSchema]);
export type FormatInput = z.infer<typeof formatInputSchema>;

export const jsonOptionsSchema = z
  .object({
    schema: z.record(z.string(), z.unknown()).optional(),
    prompt: z.string().min(1).max(4000).optional(),
  })
  .optional();

export const actionSchema = z
  .object({
    type: z.enum([
      "wait",
      "click",
      "write",
      "press",
      "scroll",
      "screenshot",
      "scrape",
      "executeJavascript",
      "pdf",
    ]),
    milliseconds: z.number().int().min(0).max(60_000).optional(),
    selector: z.string().optional(),
    text: z.string().optional(),
    key: z.string().optional(),
    direction: z.enum(["up", "down"]).optional(),
    script: z.string().max(20_000).optional(),
    all: z.boolean().optional(),
    fullPage: z.boolean().optional(),
    quality: z.number().min(1).max(100).optional(),
    viewport: z.object({ width: z.number(), height: z.number() }).optional(),
    format: z.string().optional(),
    landscape: z.boolean().optional(),
    scale: z.number().optional(),
  })
  .passthrough();
export type ScrapeAction = z.infer<typeof actionSchema>;

export const webhookObjectSchema = z.object({
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  events: z.array(z.string()).optional(),
});
export const webhookSchema = z.union([z.string().url(), webhookObjectSchema]);
export type WebhookConfig = z.infer<typeof webhookSchema>;

export const scrapeOptionsSchema = z
  .object({
    formats: z.array(formatInputSchema).min(1).max(16).optional(),
    onlyMainContent: z.boolean().optional(),
    includeTags: z.array(z.string()).max(50).optional(),
    excludeTags: z.array(z.string()).max(50).optional(),
    waitFor: z.number().int().min(0).max(30_000).optional(),
    onlyCleanContent: z.boolean().optional(),
    timeout: z.number().int().min(1_000).max(300_000).optional(),
    headers: z.record(z.string(), z.string()).optional(),
    strategy: strategySchema.optional(),
    trace: z.boolean().optional(),
    jsonOptions: jsonOptionsSchema,
    actions: z.array(actionSchema).max(50).optional(),
    location: z
      .object({
        country: z.string().optional(),
        languages: z.array(z.string()).optional(),
      })
      .optional(),
    mobile: z.boolean().optional(),
    proxy: z.string().optional(),
    blockAds: z.boolean().optional(),
    skipTlsVerification: z.boolean().optional(),
    removeBase64Images: z.boolean().optional(),
    fastMode: z.boolean().optional(),
    storeInCache: z.boolean().optional(),
    maxAge: z.number().int().min(0).optional(),
    minAge: z.number().int().min(0).optional(),
    parsers: z.array(z.union([z.string(), z.record(z.string(), z.unknown())])).optional(),
    zeroDataRetention: z.boolean().optional(),
    lockdown: z.boolean().optional(),
    redactPII: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    profile: z
      .object({
        name: z.string().min(1).max(128),
        saveChanges: z.boolean().optional(),
      })
      .optional(),
  })
  .passthrough();
export type ScrapeOptions = z.infer<typeof scrapeOptionsSchema>;

export const scrapeRequestSchema = scrapeOptionsSchema.extend({
  url: z.string().url(),
});
export type ScrapeRequest = z.infer<typeof scrapeRequestSchema>;

export const sitemapModeSchema = z.enum(["skip", "include", "only"]);

export const crawlRequestSchema = z
  .object({
    url: z.string().url(),
    limit: z.number().int().min(1).max(10_000).optional(),
    maxDiscoveryDepth: z.number().int().min(0).max(10).optional(),
    allowExternalLinks: z.boolean().optional(),
    allowSubdomains: z.boolean().optional(),
    ignoreQueryParameters: z.boolean().optional(),
    includePaths: z.array(z.string()).max(50).optional(),
    excludePaths: z.array(z.string()).max(50).optional(),
    sitemap: sitemapModeSchema.optional(),
    scrapeOptions: scrapeOptionsSchema.optional(),
    strategy: strategySchema.optional(),
    webhook: webhookSchema.optional(),
    prompt: z.string().min(1).max(10_000).optional(),
    crawlEntireDomain: z.boolean().optional(),
    regexOnFullURL: z.boolean().optional(),
    deduplicateSimilarURLs: z.boolean().optional(),
    ignoreRobotsTxt: z.boolean().optional(),
    delay: z.number().min(0).max(60).optional(),
    maxConcurrency: z.number().int().min(1).max(20).optional(),
  })
  .passthrough();
export type CrawlRequest = z.infer<typeof crawlRequestSchema>;

export const crawlParamsPreviewSchema = z
  .object({
    url: z.string().url(),
    prompt: z.string().min(1).max(4000).optional(),
  })
  .passthrough();

export const mapRequestSchema = z
  .object({
    url: z.string().url(),
    search: z.string().max(200).optional(),
    includeSubdomains: z.boolean().optional(),
    ignoreQueryParameters: z.boolean().optional(),
    limit: z.number().int().min(1).max(5000).optional(),
    /** Extra BFS hops beyond the seed page (0 = seed links only / sitemap). */
    maxDiscoveryDepth: z.number().int().min(0).max(5).optional(),
    sitemap: sitemapModeSchema.optional(),
    strategy: strategySchema.optional(),
  })
  .passthrough();
export type MapRequest = z.infer<typeof mapRequestSchema>;

export const batchScrapeRequestSchema = scrapeOptionsSchema
  .extend({
    urls: z.array(z.string().url()).min(1).max(1000),
    webhook: webhookSchema.optional(),
    ignoreInvalidURLs: z.boolean().optional(),
    maxConcurrency: z.number().int().min(1).max(20).optional(),
  })
  .passthrough();
export type BatchScrapeRequest = z.infer<typeof batchScrapeRequestSchema>;

export const extractRequestSchema = z
  .object({
    urls: z.array(z.string().url()).min(1).max(50).optional(),
    prompt: z.string().min(1).max(8000).optional(),
    schema: z.record(z.string(), z.unknown()).optional(),
    systemPrompt: z.string().max(4000).optional(),
    allowExternalLinks: z.boolean().optional(),
    enableWebSearch: z.boolean().optional(),
    includeSubdomains: z.boolean().optional(),
    strategy: strategySchema.optional(),
    webhook: webhookSchema.optional(),
  })
  .passthrough();
export type ExtractRequest = z.infer<typeof extractRequestSchema>;

export const searchRequestSchema = z
  .object({
    query: z.string().min(1).max(500),
    limit: z.number().int().min(1).max(20).optional(),
    tbs: z.string().optional(),
    location: z.string().optional(),
    country: z.string().optional(),
    page: z.number().int().min(1).max(20).optional(),
    sources: z
      .array(
        z.union([
          z.enum(["web", "news", "images"]),
          z.object({ type: z.enum(["web", "news", "images"]) }).passthrough(),
        ]),
      )
      .optional(),
    categories: z
      .array(z.union([z.string(), z.object({ type: z.string() }).passthrough()]))
      .optional(),
    includeDomains: z.array(z.string()).max(50).optional(),
    excludeDomains: z.array(z.string()).max(50).optional(),
    highlights: z.boolean().optional(),
    safe: z.boolean().optional(),
    timeout: z.number().int().min(1000).max(60_000).optional(),
    ignoreInvalidURLs: z.boolean().optional(),
    scrapeOptions: scrapeOptionsSchema.optional(),
    strategy: strategySchema.optional(),
  })
  .passthrough();
export type SearchRequest = z.infer<typeof searchRequestSchema>;

export const agentRequestSchema = z
  .object({
    prompt: z.string().min(1).max(10_000),
    urls: z.array(z.string().url()).max(20).optional(),
    schema: z.record(z.string(), z.unknown()).optional(),
    maxCredits: z.number().optional(),
    strictConstrainToURLs: z.boolean().optional(),
    model: z.string().optional(),
    strategy: strategySchema.optional(),
    webhook: webhookSchema.optional(),
  })
  .passthrough();
export type AgentRequest = z.infer<typeof agentRequestSchema>;

export const parseRequestSchema = z
  .object({
    url: z.string().url().optional(),
    file: z
      .object({
        data: z.string().min(1),
        mimeType: z.string().optional(),
        filename: z.string().optional(),
      })
      .optional(),
    formats: z.array(formatInputSchema).optional(),
    parsers: z.array(z.union([z.string(), z.record(z.string(), z.unknown())])).optional(),
    strategy: strategySchema.optional(),
  })
  .passthrough();
export type ParseRequest = z.infer<typeof parseRequestSchema>;

export const monitorCreateSchema = z
  .object({
    type: z.enum(["page", "website", "search"]).optional(),
    url: z.string().url().optional(),
    query: z.string().optional(),
    cadence: z.enum(["hourly", "daily", "weekly"]).optional(),
    intervalMinutes: z.number().int().min(1).max(10_080).optional(),
    webhook: webhookSchema.optional(),
    scrapeOptions: scrapeOptionsSchema.optional(),
  })
  .passthrough();
export type MonitorCreateRequest = z.infer<typeof monitorCreateSchema>;

export const interactRequestSchema = z
  .object({
    url: z.string().url(),
    actions: z.array(actionSchema).max(50).optional(),
    strategy: strategySchema.optional(),
    scrapeOptions: scrapeOptionsSchema.optional(),
  })
  .passthrough();
export type InteractRequest = z.infer<typeof interactRequestSchema>;

export type ExecutionTraceStep = {
  tier: Strategy | "fetch";
  ok: boolean;
  durationMs: number;
  reason?: string;
};

export type PageMetadata = {
  title: string | null;
  description: string | null;
  language?: string | null;
  sourceURL: string;
  url?: string | null;
  statusCode: number;
  contentType: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImage?: string | null;
  ogUrl?: string | null;
  favicon?: string | null;
  error?: string;
};

export type ScrapeData = {
  markdown?: string;
  html?: string;
  rawHtml?: string;
  links?: string[];
  screenshot?: string;
  json?: unknown;
  summary?: string;
  images?: string[];
  branding?: Record<string, unknown>;
  product?: Record<string, unknown> | null;
  menu?: Record<string, unknown> | null;
  changeTracking?: Record<string, unknown>;
  attributes?: Record<string, string[]>;
  answer?: string | null;
  highlights?: string | null;
  audio?: string | null;
  video?: string | null;
  warning?: string;
  metadata: PageMetadata;
  actions?: unknown;
  trace?: ExecutionTraceStep[];
};

export type ScrapeResponse = {
  success: true;
  data: ScrapeData;
};

export type CrawlStartResponse = {
  success: true;
  id: string;
  url: string;
  invalidURLs?: string[];
};

export type CrawlStatus = "scraping" | "completed" | "failed" | "cancelled";

export type CrawlStatusResponse = {
  success: true;
  status: CrawlStatus;
  total: number;
  completed: number;
  creditsUsed: number;
  expiresAt: string;
  data: ScrapeData[];
  next?: string | null;
  error?: string;
};

export type MapResponse = {
  success: true;
  links: string[];
};

export type SearchResult = {
  url: string;
  title: string | null;
  description: string | null;
  markdown?: string;
  html?: string;
  rawHtml?: string;
  links?: string[];
  highlights?: string | null;
  category?: string;
  metadata?: PageMetadata;
};

export type SearchResponse = {
  success: true;
  data: {
    web: SearchResult[];
    news?: SearchResult[];
    images?: SearchResult[];
  };
  warning?: string;
};

export function formatNames(formats?: FormatInput[]): FormatName[] {
  if (!formats?.length) return [...DEFAULT_FORMATS];
  return formats.map((item) => (typeof item === "string" ? item : item.type));
}

export function jsonFormatOptions(
  formats: FormatInput[] | undefined,
  jsonOptions?: { schema?: Record<string, unknown>; prompt?: string },
): { schema?: Record<string, unknown>; prompt?: string } | undefined {
  const object = formats?.find((item) => typeof item !== "string" && item.type === "json") as
    | FormatObject
    | undefined;
  if (object) {
    return { schema: object.schema, prompt: object.prompt };
  }
  if (formats?.some((item) => item === "json") || jsonOptions) {
    return jsonOptions ?? { prompt: "Extract the main structured data from this page." };
  }
  return undefined;
}

export function changeTrackingTag(formats?: FormatInput[]): string | undefined {
  const object = formats?.find(
    (item) => typeof item !== "string" && item.type === "changeTracking",
  ) as FormatObject | undefined;
  return object?.tag;
}

export function attributeSelectors(
  formats?: FormatInput[],
): Array<{ selector: string; attribute: string }> {
  const object = formats?.find((item) => typeof item !== "string" && item.type === "attributes") as
    | FormatObject
    | undefined;
  return object?.selectors ?? [];
}

export function wantsScreenshot(formats?: FormatInput[]): boolean {
  return formatNames(formats).some((name) => name.startsWith("screenshot"));
}

export function questionText(formats?: FormatInput[]): string | undefined {
  const object = formats?.find(
    (item) => typeof item !== "string" && (item.type === "question" || item.type === "query"),
  ) as FormatObject | undefined;
  return object?.question ?? object?.prompt;
}

export function highlightsQuery(formats?: FormatInput[]): string | undefined {
  const object = formats?.find((item) => typeof item !== "string" && item.type === "highlights") as
    | FormatObject
    | undefined;
  return object?.prompt ?? object?.question;
}

export function sourceNames(
  sources?: Array<string | { type: string }>,
): Array<"web" | "news" | "images"> {
  if (!sources?.length) return ["web"];
  return sources.map((item) => (typeof item === "string" ? item : item.type)) as Array<
    "web" | "news" | "images"
  >;
}

export const DEFAULT_FORMATS: FormatName[] = ["markdown"];
export const DEFAULT_MAX_AGE_MS = 172_800_000;
export const DEFAULT_CRAWL_LIMIT = 10;
export const DEFAULT_MAP_LIMIT = 100;
export const DEFAULT_SEARCH_LIMIT = 5;
export const DEFAULT_BATCH_LIMIT = 50;
