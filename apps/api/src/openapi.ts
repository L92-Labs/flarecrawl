/**
 * OpenAPI 3.1 document for the Flarecrawl Worker.
 *
 * Kept as a hand-written spec (Zod 4 has no first-class OpenAPI exporter
 * we want to bundle) so `/docs` stays in lockstep with `routes/v2.ts` and
 * `packages/shared` without pulling swagger-codegen into the Worker.
 */
export type JsonSchema = Record<string, unknown>;

export type OpenAPIDocument = {
  openapi: string;
  info: Record<string, unknown>;
  servers: Array<{ url: string; description?: string }>;
  tags: Array<{ name: string; description: string }>;
  paths: Record<string, unknown>;
  components: Record<string, unknown>;
};

const FORMAT_NAMES = [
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
] as const;

const STRATEGY = ["auto", "fetch", "kitesurf", "browser"] as const;

const formatName: JsonSchema = {
  type: "string",
  enum: [...FORMAT_NAMES],
  description:
    "Output format. `audio`/`video` transcribe direct media URLs via Workers AI Whisper (YouTube/streaming later; proxy later).",
};

const formatObject: JsonSchema = {
  type: "object",
  additionalProperties: true,
  properties: {
    type: formatName,
    prompt: { type: "string", minLength: 1, maxLength: 10_000 },
    question: { type: "string", minLength: 1, maxLength: 10_000 },
    schema: { type: "object", additionalProperties: true },
    fullPage: { type: "boolean" },
    quality: { type: "number", minimum: 1, maximum: 100 },
    viewport: {
      type: "object",
      required: ["width", "height"],
      properties: {
        width: { type: "integer", minimum: 1, maximum: 7680 },
        height: { type: "integer", minimum: 1, maximum: 4320 },
      },
    },
    modes: { type: "array", items: { type: "string" } },
    mode: { type: "string", enum: ["fast", "auto", "ocr"] },
    maxPages: { type: "integer", minimum: 1, maximum: 10_000 },
    tag: { type: "string", maxLength: 80 },
    selectors: {
      type: "array",
      items: {
        type: "object",
        required: ["selector", "attribute"],
        properties: {
          selector: { type: "string" },
          attribute: { type: "string" },
        },
      },
    },
  },
  required: ["type"],
};

const formatInput: JsonSchema = {
  oneOf: [formatName, formatObject],
};

const action: JsonSchema = {
  type: "object",
  additionalProperties: true,
  required: ["type"],
  properties: {
    type: {
      type: "string",
      enum: [
        "wait",
        "click",
        "write",
        "press",
        "scroll",
        "screenshot",
        "scrape",
        "executeJavascript",
        "pdf",
      ],
    },
    milliseconds: { type: "integer", minimum: 0, maximum: 60_000 },
    selector: { type: "string" },
    text: { type: "string" },
    key: { type: "string" },
    direction: { type: "string", enum: ["up", "down"] },
    script: { type: "string", maxLength: 20_000 },
    all: { type: "boolean", description: "For `click`: click every matching node." },
    fullPage: { type: "boolean" },
    quality: { type: "number", minimum: 1, maximum: 100 },
    viewport: {
      type: "object",
      properties: {
        width: { type: "number" },
        height: { type: "number" },
      },
    },
    format: { type: "string" },
    landscape: { type: "boolean" },
    scale: { type: "number" },
  },
};

const webhook: JsonSchema = {
  oneOf: [
    { type: "string", format: "uri" },
    {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string", format: "uri" },
        headers: { type: "object", additionalProperties: { type: "string" } },
        metadata: { type: "object", additionalProperties: true },
        events: { type: "array", items: { type: "string" } },
      },
    },
  ],
};

const scrapeOptionsProperties: Record<string, JsonSchema> = {
  formats: {
    type: "array",
    minItems: 1,
    maxItems: 16,
    items: formatInput,
    description: "Default: `[\"markdown\"]`.",
  },
  onlyMainContent: { type: "boolean", default: true },
  includeTags: { type: "array", maxItems: 50, items: { type: "string" } },
  excludeTags: { type: "array", maxItems: 50, items: { type: "string" } },
  waitFor: { type: "integer", minimum: 0, maximum: 30_000 },
  onlyCleanContent: { type: "boolean" },
  timeout: { type: "integer", minimum: 1000, maximum: 300_000 },
  headers: { type: "object", additionalProperties: { type: "string" } },
  strategy: {
    type: "string",
    enum: [...STRATEGY],
    default: "auto",
    description:
      "Renderer ladder: Fetch → Kitesurf → Browser Run Quick Actions → CDP. `auto` escalates on SPA shells.",
  },
  trace: { type: "boolean", description: "Include renderer-ladder steps on the response." },
  jsonOptions: {
    type: "object",
    properties: {
      schema: { type: "object", additionalProperties: true },
      prompt: { type: "string", minLength: 1, maxLength: 4000 },
    },
  },
  actions: { type: "array", maxItems: 50, items: { $ref: "#/components/schemas/Action" } },
  location: {
    type: "object",
    properties: {
      country: { type: "string" },
      languages: { type: "array", items: { type: "string" } },
    },
  },
  mobile: { type: "boolean", description: "Send a mobile User-Agent." },
  proxy: { type: "string" },
  blockAds: { type: "boolean" },
  skipTlsVerification: { type: "boolean" },
  removeBase64Images: { type: "boolean" },
  fastMode: { type: "boolean" },
  storeInCache: { type: "boolean" },
  maxAge: {
    type: "integer",
    minimum: 0,
    default: 172_800_000,
    description: "Serve from KV cache if younger than this many ms (default 2 days).",
  },
  minAge: { type: "integer", minimum: 0 },
  parsers: {
    type: "array",
    items: {
      oneOf: [{ type: "string" }, { type: "object", additionalProperties: true }],
    },
  },
  zeroDataRetention: { type: "boolean" },
  lockdown: { type: "boolean", description: "Cache-only; do not fetch live." },
  redactPII: {
    oneOf: [{ type: "boolean" }, { type: "object", additionalProperties: true }],
  },
  profile: {
    type: "object",
    required: ["name"],
    properties: {
      name: { type: "string", minLength: 1, maxLength: 128 },
      saveChanges: { type: "boolean" },
    },
  },
};

function jsonBody(schemaRef: string, example?: unknown): Record<string, unknown> {
  return {
    required: true,
    content: {
      "application/json": {
        schema: { $ref: schemaRef },
        ...(example === undefined ? {} : { example }),
      },
    },
  };
}

function jsonOk(schemaRef: string, description = "OK"): Record<string, unknown> {
  return {
    description,
    content: {
      "application/json": { schema: { $ref: schemaRef } },
    },
  };
}

const errorResponses = {
  "400": jsonOk("#/components/schemas/ErrorEnvelope", "Bad request"),
  "401": jsonOk("#/components/schemas/ErrorEnvelope", "Missing or invalid API key"),
  "404": jsonOk("#/components/schemas/ErrorEnvelope", "Not found"),
  "503": jsonOk("#/components/schemas/ErrorEnvelope", "Upstream or binding unavailable"),
};

function authed(
  method: Record<string, unknown>,
): Record<string, unknown> {
  return { security: [{ bearerAuth: [] }], ...method };
}

function idParam(name: string, description: string): Record<string, unknown> {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string" },
  };
}

export function openApiSpec(baseUrl: string): OpenAPIDocument {
  const origin = baseUrl.replace(/\/$/, "");
  return {
    openapi: "3.1.0",
    info: {
      title: "Flarecrawl API",
      version: "0.1.0",
      summary: "Firecrawl-shaped scrape, crawl, map, search, and extract on Cloudflare Workers.",
      description: [
        "Bearer auth: `Authorization: Bearer fc-…`. Mint keys with `POST /admin/keys` using `ADMIN_TOKEN`.",
        "",
        "**Renderer ladder** (`strategy`): `fetch` → Kitesurf → Browser Run Quick Actions → CDP. Default `auto`.",
        "",
        "**MCP** is at `/mcp` (same Bearer key). Tools: `scrape`, `crawl`, `check_crawl_status`, `map`, `extract`, `search`, `agent`, `check_agent_status`, `batch_scrape`.",
        "",
        "### Honest gaps vs Firecrawl Cloud",
        "- Search is DuckDuckGo HTML, not a proprietary index.",
        "- Interact sessions are one-shot (no persistent Playwright Durable Object).",
        "- `audio` / `video` formats transcribe direct media URLs with Whisper; streaming hosts and residential proxy are later.",
        "- PDF/office parse uses anydoc WASM (text layer only; no OCR).",
        "- No CAPTCHA, stealth, or residential proxies.",
      ].join("\n"),
      contact: { name: "Flarecrawl" },
      license: { name: "UNLICENSED" },
    },
    servers: [{ url: origin, description: "This Worker" }],
    tags: [
      { name: "Health", description: "Liveness, readiness, and greeting." },
      { name: "Docs", description: "This spec and Swagger UI." },
      { name: "Admin", description: "Mint `fc-` API keys. Uses `ADMIN_TOKEN`, not an API key." },
      { name: "Scrape", description: "Single-URL scrape." },
      { name: "Crawl", description: "Async multi-page crawl via Queues + D1." },
      { name: "Map", description: "Link discovery without a full crawl." },
      { name: "Batch", description: "Async scrape of a URL list." },
      { name: "Extract", description: "Structured JSON via Workers AI (heuristic fallback)." },
      { name: "Search", description: "DuckDuckGo HTML search, optional scrape of results." },
      { name: "Agent", description: "Search + scrape + synthesize job." },
      { name: "Parse", description: "URL or uploaded HTML/text/PDF/office bytes." },
      { name: "Interact", description: "One-shot browser actions (not a persistent session)." },
      { name: "Monitor", description: "Scheduled recrawl via cron." },
      { name: "Team", description: "Usage, queue, and activity ledgers." },
      { name: "MCP", description: "Model Context Protocol endpoint." },
    ],
    paths: {
      "/": {
        get: {
          tags: ["Health"],
          summary: "Greeting and endpoint index",
          security: [],
          responses: { "200": jsonOk("#/components/schemas/RootResponse") },
        },
      },
      "/healthz": {
        get: {
          tags: ["Health"],
          summary: "Liveness",
          security: [],
          responses: { "200": { description: "Worker is executing" } },
        },
      },
      "/readyz": {
        get: {
          tags: ["Health"],
          summary: "Readiness (KV, R2, D1)",
          security: [],
          responses: {
            "200": { description: "Bindings answer" },
            "503": jsonOk("#/components/schemas/ErrorEnvelope"),
          },
        },
      },
      "/docs": {
        get: {
          tags: ["Docs"],
          summary: "Swagger UI",
          security: [],
          responses: { "200": { description: "HTML" } },
        },
      },
      "/openapi.json": {
        get: {
          tags: ["Docs"],
          summary: "OpenAPI 3.1 document",
          security: [],
          responses: {
            "200": {
              description: "OpenAPI JSON",
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
      "/mcp": {
        post: {
          tags: ["MCP"],
          summary: "MCP JSON-RPC (streamable HTTP)",
          description:
            "Same Bearer key as `/v2`. Tools: scrape, crawl, check_crawl_status, map, extract, search, agent, check_agent_status, batch_scrape.",
          security: [{ bearerAuth: [] }],
          responses: { "200": { description: "MCP response" }, "401": jsonOk("#/components/schemas/ErrorEnvelope") },
        },
      },
      "/admin/keys": {
        post: {
          tags: ["Admin"],
          summary: "Mint an API key",
          security: [{ adminAuth: [] }],
          requestBody: jsonBody("#/components/schemas/CreateKeyRequest", { name: "demo" }),
          responses: {
            "201": jsonOk("#/components/schemas/CreateKeyResponse", "Created"),
            "401": jsonOk("#/components/schemas/ErrorEnvelope"),
          },
        },
      },
      "/v2/scrape": {
        post: authed({
          tags: ["Scrape"],
          summary: "Scrape a URL",
          requestBody: jsonBody("#/components/schemas/ScrapeRequest", {
            url: "https://example.com/",
            formats: ["markdown", "metadata"],
            strategy: "fetch",
          }),
          responses: { "200": jsonOk("#/components/schemas/ScrapeResponse"), ...errorResponses },
        }),
      },
      "/v2/crawl": {
        post: authed({
          tags: ["Crawl"],
          summary: "Start a crawl",
          requestBody: jsonBody("#/components/schemas/CrawlRequest", {
            url: "https://example.com/",
            limit: 10,
            strategy: "auto",
          }),
          responses: { "200": jsonOk("#/components/schemas/JobStartResponse"), ...errorResponses },
        }),
      },
      "/v2/crawl/params-preview": {
        post: authed({
          tags: ["Crawl"],
          summary: "Preview crawl params from a prompt",
          requestBody: jsonBody("#/components/schemas/CrawlParamsPreviewRequest"),
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/crawl/active": {
        get: authed({
          tags: ["Crawl"],
          summary: "List active crawls for this key",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/crawl/{id}": {
        get: authed({
          tags: ["Crawl"],
          summary: "Crawl job status",
          parameters: [idParam("id", "Crawl job id")],
          responses: { "200": jsonOk("#/components/schemas/CrawlStatusResponse"), ...errorResponses },
        }),
        delete: authed({
          tags: ["Crawl"],
          summary: "Cancel a crawl",
          parameters: [idParam("id", "Crawl job id")],
          responses: { "200": jsonOk("#/components/schemas/CancelledResponse"), ...errorResponses },
        }),
      },
      "/v2/crawl/{id}/errors": {
        get: authed({
          tags: ["Crawl"],
          summary: "Per-URL crawl errors",
          parameters: [idParam("id", "Crawl job id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/map": {
        post: authed({
          tags: ["Map"],
          summary: "Discover links",
          requestBody: jsonBody("#/components/schemas/MapRequest", {
            url: "https://example.com/",
            limit: 100,
          }),
          responses: { "200": jsonOk("#/components/schemas/MapResponse"), ...errorResponses },
        }),
      },
      "/v2/batch/scrape": {
        post: authed({
          tags: ["Batch"],
          summary: "Start a batch scrape",
          requestBody: jsonBody("#/components/schemas/BatchScrapeRequest", {
            urls: ["https://example.com/"],
            formats: ["markdown"],
          }),
          responses: { "200": jsonOk("#/components/schemas/JobStartResponse"), ...errorResponses },
        }),
      },
      "/v2/batch/scrape/{id}": {
        get: authed({
          tags: ["Batch"],
          summary: "Batch scrape status",
          parameters: [idParam("id", "Batch job id")],
          responses: { "200": jsonOk("#/components/schemas/CrawlStatusResponse"), ...errorResponses },
        }),
        delete: authed({
          tags: ["Batch"],
          summary: "Cancel a batch scrape",
          parameters: [idParam("id", "Batch job id")],
          responses: { "200": jsonOk("#/components/schemas/CancelledResponse"), ...errorResponses },
        }),
      },
      "/v2/batch/scrape/{id}/errors": {
        get: authed({
          tags: ["Batch"],
          summary: "Batch scrape errors",
          parameters: [idParam("id", "Batch job id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/extract": {
        post: authed({
          tags: ["Extract"],
          summary: "Start structured extract",
          description: "Requires `urls` and/or `enableWebSearch`. Uses Workers AI when bound.",
          requestBody: jsonBody("#/components/schemas/ExtractRequest"),
          responses: { "200": jsonOk("#/components/schemas/JobStartResponse"), ...errorResponses },
        }),
      },
      "/v2/extract/{id}": {
        get: authed({
          tags: ["Extract"],
          summary: "Extract job status",
          parameters: [idParam("id", "Extract job id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/search": {
        post: authed({
          tags: ["Search"],
          summary: "Search the web (DuckDuckGo HTML)",
          requestBody: jsonBody("#/components/schemas/SearchRequest", {
            query: "cloudflare workers",
            limit: 5,
          }),
          responses: { "200": jsonOk("#/components/schemas/SearchResponse"), ...errorResponses },
        }),
      },
      "/v2/search/research/papers": {
        post: authed({
          tags: ["Search"],
          summary: "Search arXiv via DDG (`site:arxiv.org`)",
          requestBody: jsonBody("#/components/schemas/QueryRequest"),
          responses: { "200": jsonOk("#/components/schemas/SearchResponse"), ...errorResponses },
        }),
        get: authed({
          tags: ["Search"],
          summary: "Search arXiv (`q` or `query`)",
          parameters: [
            {
              name: "q",
              in: "query",
              schema: { type: "string" },
            },
            {
              name: "query",
              in: "query",
              schema: { type: "string" },
            },
          ],
          responses: { "200": jsonOk("#/components/schemas/SearchResponse"), ...errorResponses },
        }),
      },
      "/v2/search/developer": {
        post: authed({
          tags: ["Search"],
          summary: "Search GitHub via DDG (`site:github.com`)",
          requestBody: jsonBody("#/components/schemas/QueryRequest"),
          responses: { "200": jsonOk("#/components/schemas/SearchResponse"), ...errorResponses },
        }),
      },
      "/v2/agent": {
        post: authed({
          tags: ["Agent"],
          summary: "Start a research agent job",
          requestBody: jsonBody("#/components/schemas/AgentRequest"),
          responses: { "200": jsonOk("#/components/schemas/JobStartResponse"), ...errorResponses },
        }),
      },
      "/v2/agent/{jobId}": {
        get: authed({
          tags: ["Agent"],
          summary: "Agent job status",
          parameters: [idParam("jobId", "Agent job id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
        delete: authed({
          tags: ["Agent"],
          summary: "Cancel an agent job",
          parameters: [idParam("jobId", "Agent job id")],
          responses: { "200": jsonOk("#/components/schemas/CancelledResponse"), ...errorResponses },
        }),
      },
      "/v2/parse": {
        post: authed({
          tags: ["Parse"],
          summary: "Parse a URL or uploaded file",
          description:
            "Upload `file.data` as base64 (or a data URL). PDF and office (doc/docx, ppt/pptx, xls/xlsx, odt/ods/odp, rtf, epub, csv) go through anydoc WASM, 20MB cap, text layer only.",
          requestBody: jsonBody("#/components/schemas/ParseRequest"),
          responses: { "200": jsonOk("#/components/schemas/ScrapeResponse"), ...errorResponses },
        }),
      },
      "/v2/interact": {
        post: authed({
          tags: ["Interact"],
          summary: "Start a one-shot interact session",
          description: "Runs scrape `actions` once. Not a persistent browser profile.",
          requestBody: jsonBody("#/components/schemas/InteractRequest"),
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
        get: authed({
          tags: ["Interact"],
          summary: "List interact sessions for this key",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/interact/{sessionId}/execute": {
        post: authed({
          tags: ["Interact"],
          summary: "Execute more actions on a session",
          parameters: [idParam("sessionId", "Interact session id")],
          requestBody: jsonBody("#/components/schemas/InteractExecuteRequest"),
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/interact/{sessionId}": {
        delete: authed({
          tags: ["Interact"],
          summary: "Delete an interact session",
          parameters: [idParam("sessionId", "Interact session id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/monitor": {
        post: authed({
          tags: ["Monitor"],
          summary: "Create a monitor",
          description: "Requires `url` or `query`. Cron ticks every minute.",
          requestBody: jsonBody("#/components/schemas/MonitorCreateRequest"),
          responses: { "201": jsonOk("#/components/schemas/SuccessData", "Created"), ...errorResponses },
        }),
        get: authed({
          tags: ["Monitor"],
          summary: "List monitors",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/monitor/{monitorId}": {
        get: authed({
          tags: ["Monitor"],
          summary: "Get a monitor",
          parameters: [idParam("monitorId", "Monitor id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
        delete: authed({
          tags: ["Monitor"],
          summary: "Delete a monitor",
          parameters: [idParam("monitorId", "Monitor id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/monitor/{monitorId}/run": {
        post: authed({
          tags: ["Monitor"],
          summary: "Run a monitor now",
          parameters: [idParam("monitorId", "Monitor id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/monitor/{monitorId}/checks": {
        get: authed({
          tags: ["Monitor"],
          summary: "Monitor check history",
          parameters: [idParam("monitorId", "Monitor id")],
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), ...errorResponses },
        }),
      },
      "/v2/team/credit-usage": {
        get: authed({
          tags: ["Team"],
          summary: "Credit usage",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/team/credit-usage/historical": {
        get: authed({
          tags: ["Team"],
          summary: "Historical credit usage",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/team/token-usage": {
        get: authed({
          tags: ["Team"],
          summary: "Token usage",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/team/token-usage/historical": {
        get: authed({
          tags: ["Team"],
          summary: "Historical token usage",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/team/queue-status": {
        get: authed({
          tags: ["Team"],
          summary: "Queue status",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/team/activity": {
        get: authed({
          tags: ["Team"],
          summary: "Recent activity",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/team/threat-protection": {
        get: authed({
          tags: ["Team"],
          summary: "Threat protection (stub)",
          description: "Always `{ enabled: false, blocklist: [] }`. Writes are out of scope.",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
      "/v2/feedback": {
        post: authed({
          tags: ["Team"],
          summary: "Ack feedback (no-op)",
          responses: { "200": jsonOk("#/components/schemas/Success"), "401": errorResponses["401"] },
        }),
      },
      "/v2/support/ask": {
        post: authed({
          tags: ["Team"],
          summary: "Short product FAQ",
          responses: { "200": jsonOk("#/components/schemas/SuccessData"), "401": errorResponses["401"] },
        }),
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "fc-",
          description: "API key minted by `POST /admin/keys`. Prefix `fc-`.",
        },
        adminAuth: {
          type: "http",
          scheme: "bearer",
          description: "The Worker `ADMIN_TOKEN` secret. Not an `fc-` key.",
        },
      },
      schemas: {
        ErrorEnvelope: {
          type: "object",
          required: ["ok", "error"],
          properties: {
            ok: { type: "boolean", enum: [false] },
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: {
                  type: "string",
                  enum: [
                    "bad_request",
                    "unauthorized",
                    "forbidden",
                    "not_found",
                    "method_not_allowed",
                    "conflict",
                    "payment_required",
                    "rate_limited",
                    "service_unavailable",
                    "internal_error",
                  ],
                },
                message: { type: "string" },
                details: {},
              },
            },
          },
        },
        Success: {
          type: "object",
          properties: { success: { type: "boolean" } },
        },
        SuccessData: {
          type: "object",
          additionalProperties: true,
          properties: {
            success: { type: "boolean" },
            data: {},
          },
        },
        CancelledResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            status: { type: "string", example: "cancelled" },
          },
        },
        RootResponse: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            name: { type: "string" },
            message: { type: "string" },
            docs: { type: "string", example: "/docs" },
            openapi: { type: "string", example: "/openapi.json" },
          },
        },
        CreateKeyRequest: {
          type: "object",
          properties: { name: { type: "string" } },
        },
        CreateKeyResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            id: { type: "string" },
            prefix: { type: "string" },
            key: { type: "string", description: "Shown once. Store it." },
          },
        },
        FormatName: formatName,
        FormatObject: formatObject,
        FormatInput: formatInput,
        Action: action,
        Webhook: webhook,
        ScrapeOptions: {
          type: "object",
          additionalProperties: true,
          properties: scrapeOptionsProperties,
        },
        ScrapeRequest: {
          type: "object",
          additionalProperties: true,
          required: ["url"],
          properties: {
            url: { type: "string", format: "uri" },
            ...scrapeOptionsProperties,
          },
        },
        PageMetadata: {
          type: "object",
          properties: {
            title: { type: ["string", "null"] },
            description: { type: ["string", "null"] },
            language: { type: ["string", "null"] },
            sourceURL: { type: "string" },
            url: { type: ["string", "null"] },
            statusCode: { type: "integer" },
            contentType: { type: ["string", "null"] },
            ogTitle: { type: ["string", "null"] },
            ogDescription: { type: ["string", "null"] },
            ogImage: { type: ["string", "null"] },
            ogUrl: { type: ["string", "null"] },
            favicon: { type: ["string", "null"] },
            error: { type: "string" },
          },
        },
        ScrapeData: {
          type: "object",
          required: ["metadata"],
          properties: {
            markdown: { type: "string" },
            html: { type: "string" },
            rawHtml: { type: "string" },
            links: { type: "array", items: { type: "string" } },
            screenshot: { type: "string" },
            json: {},
            summary: { type: "string" },
            images: { type: "array", items: { type: "string" } },
            branding: { type: "object", additionalProperties: true },
            product: { type: ["object", "null"], additionalProperties: true },
            menu: { type: ["object", "null"], additionalProperties: true },
            changeTracking: { type: "object", additionalProperties: true },
            attributes: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
            answer: { type: ["string", "null"] },
            highlights: { type: ["string", "null"] },
            audio: { type: ["string", "null"] },
            video: { type: ["string", "null"] },
            warning: { type: "string" },
            metadata: { $ref: "#/components/schemas/PageMetadata" },
            actions: {},
            trace: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  tier: { type: "string" },
                  ok: { type: "boolean" },
                  durationMs: { type: "number" },
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        ScrapeResponse: {
          type: "object",
          required: ["success", "data"],
          properties: {
            success: { type: "boolean", enum: [true] },
            data: { $ref: "#/components/schemas/ScrapeData" },
          },
        },
        CrawlRequest: {
          type: "object",
          additionalProperties: true,
          required: ["url"],
          properties: {
            url: { type: "string", format: "uri" },
            limit: { type: "integer", minimum: 1, maximum: 10_000, default: 10 },
            maxDiscoveryDepth: { type: "integer", minimum: 0, maximum: 10 },
            allowExternalLinks: { type: "boolean" },
            allowSubdomains: { type: "boolean" },
            ignoreQueryParameters: { type: "boolean" },
            includePaths: { type: "array", maxItems: 50, items: { type: "string" } },
            excludePaths: { type: "array", maxItems: 50, items: { type: "string" } },
            sitemap: { type: "string", enum: ["skip", "include", "only"], default: "include" },
            scrapeOptions: { $ref: "#/components/schemas/ScrapeOptions" },
            strategy: { type: "string", enum: [...STRATEGY] },
            webhook: { $ref: "#/components/schemas/Webhook" },
            prompt: { type: "string", minLength: 1, maxLength: 10_000 },
            crawlEntireDomain: {
              type: "boolean",
              description: "When false (default), stay on child paths of the seed URL.",
            },
            regexOnFullURL: { type: "boolean" },
            deduplicateSimilarURLs: { type: "boolean" },
            ignoreRobotsTxt: { type: "boolean" },
            delay: { type: "number", minimum: 0, maximum: 60 },
            maxConcurrency: { type: "integer", minimum: 1, maximum: 20 },
          },
        },
        CrawlParamsPreviewRequest: {
          type: "object",
          additionalProperties: true,
          required: ["url"],
          properties: {
            url: { type: "string", format: "uri" },
            prompt: { type: "string", minLength: 1, maxLength: 4000 },
          },
        },
        JobStartResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            id: { type: "string" },
            url: { type: "string" },
            invalidURLs: { type: "array", items: { type: "string" } },
          },
        },
        CrawlStatusResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            status: { type: "string", enum: ["scraping", "completed", "failed", "cancelled"] },
            total: { type: "integer" },
            completed: { type: "integer" },
            creditsUsed: { type: "integer" },
            expiresAt: { type: "string" },
            data: { type: "array", items: { $ref: "#/components/schemas/ScrapeData" } },
            next: { type: ["string", "null"] },
            error: { type: "string" },
          },
        },
        MapRequest: {
          type: "object",
          additionalProperties: true,
          required: ["url"],
          properties: {
            url: { type: "string", format: "uri" },
            search: { type: "string", maxLength: 200 },
            includeSubdomains: { type: "boolean", default: true },
            ignoreQueryParameters: { type: "boolean" },
            limit: { type: "integer", minimum: 1, maximum: 5000, default: 100 },
            sitemap: { type: "string", enum: ["skip", "include", "only"] },
            strategy: { type: "string", enum: [...STRATEGY] },
          },
        },
        MapResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            links: { type: "array", items: { type: "string" } },
          },
        },
        BatchScrapeRequest: {
          type: "object",
          additionalProperties: true,
          required: ["urls"],
          properties: {
            urls: { type: "array", minItems: 1, maxItems: 1000, items: { type: "string", format: "uri" } },
            webhook: { $ref: "#/components/schemas/Webhook" },
            ignoreInvalidURLs: { type: "boolean" },
            maxConcurrency: { type: "integer", minimum: 1, maximum: 20 },
            ...scrapeOptionsProperties,
          },
        },
        ExtractRequest: {
          type: "object",
          additionalProperties: true,
          properties: {
            urls: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", format: "uri" } },
            prompt: { type: "string", minLength: 1, maxLength: 8000 },
            schema: { type: "object", additionalProperties: true },
            systemPrompt: { type: "string", maxLength: 4000 },
            allowExternalLinks: { type: "boolean" },
            enableWebSearch: { type: "boolean" },
            includeSubdomains: { type: "boolean" },
            strategy: { type: "string", enum: [...STRATEGY] },
            webhook: { $ref: "#/components/schemas/Webhook" },
          },
        },
        SearchRequest: {
          type: "object",
          additionalProperties: true,
          required: ["query"],
          properties: {
            query: { type: "string", minLength: 1, maxLength: 500 },
            limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
            tbs: { type: "string" },
            location: { type: "string" },
            country: { type: "string" },
            page: { type: "integer", minimum: 1, maximum: 20 },
            sources: {
              type: "array",
              items: {
                oneOf: [
                  { type: "string", enum: ["web", "news", "images"] },
                  {
                    type: "object",
                    additionalProperties: true,
                    required: ["type"],
                    properties: { type: { type: "string", enum: ["web", "news", "images"] } },
                  },
                ],
              },
            },
            categories: {
              type: "array",
              items: {
                oneOf: [
                  { type: "string" },
                  { type: "object", additionalProperties: true, properties: { type: { type: "string" } } },
                ],
              },
            },
            includeDomains: { type: "array", maxItems: 50, items: { type: "string" } },
            excludeDomains: { type: "array", maxItems: 50, items: { type: "string" } },
            highlights: { type: "boolean" },
            safe: { type: "boolean" },
            timeout: { type: "integer", minimum: 1000, maximum: 60_000 },
            ignoreInvalidURLs: { type: "boolean" },
            scrapeOptions: { $ref: "#/components/schemas/ScrapeOptions" },
            strategy: { type: "string", enum: [...STRATEGY] },
          },
        },
        SearchResult: {
          type: "object",
          properties: {
            url: { type: "string" },
            title: { type: ["string", "null"] },
            description: { type: ["string", "null"] },
            markdown: { type: "string" },
            html: { type: "string" },
            rawHtml: { type: "string" },
            links: { type: "array", items: { type: "string" } },
            highlights: { type: ["string", "null"] },
            category: { type: "string" },
            metadata: { $ref: "#/components/schemas/PageMetadata" },
          },
        },
        SearchResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            warning: { type: "string" },
            data: {
              type: "object",
              properties: {
                web: { type: "array", items: { $ref: "#/components/schemas/SearchResult" } },
                news: { type: "array", items: { $ref: "#/components/schemas/SearchResult" } },
                images: { type: "array", items: { $ref: "#/components/schemas/SearchResult" } },
              },
            },
          },
        },
        AgentRequest: {
          type: "object",
          additionalProperties: true,
          required: ["prompt"],
          properties: {
            prompt: { type: "string", minLength: 1, maxLength: 10_000 },
            urls: { type: "array", maxItems: 20, items: { type: "string", format: "uri" } },
            schema: { type: "object", additionalProperties: true },
            maxCredits: { type: "number" },
            strictConstrainToURLs: { type: "boolean" },
            model: { type: "string" },
            strategy: { type: "string", enum: [...STRATEGY] },
            webhook: { $ref: "#/components/schemas/Webhook" },
          },
        },
        ParseRequest: {
          type: "object",
          additionalProperties: true,
          properties: {
            url: { type: "string", format: "uri" },
            file: {
              type: "object",
              required: ["data"],
              properties: {
                data: { type: "string", minLength: 1, description: "Base64 or data URL." },
                mimeType: { type: "string" },
                filename: { type: "string" },
              },
            },
            formats: { type: "array", items: { $ref: "#/components/schemas/FormatInput" } },
            parsers: {
              type: "array",
              items: {
                oneOf: [{ type: "string" }, { type: "object", additionalProperties: true }],
              },
            },
            strategy: { type: "string", enum: [...STRATEGY] },
          },
        },
        MonitorCreateRequest: {
          type: "object",
          additionalProperties: true,
          properties: {
            type: { type: "string", enum: ["page", "website", "search"] },
            url: { type: "string", format: "uri" },
            query: { type: "string" },
            cadence: { type: "string", enum: ["hourly", "daily", "weekly"] },
            intervalMinutes: { type: "integer", minimum: 1, maximum: 10_080 },
            webhook: { $ref: "#/components/schemas/Webhook" },
            scrapeOptions: { $ref: "#/components/schemas/ScrapeOptions" },
          },
        },
        InteractRequest: {
          type: "object",
          additionalProperties: true,
          required: ["url"],
          properties: {
            url: { type: "string", format: "uri" },
            actions: { type: "array", maxItems: 50, items: { $ref: "#/components/schemas/Action" } },
            strategy: { type: "string", enum: [...STRATEGY] },
            scrapeOptions: { $ref: "#/components/schemas/ScrapeOptions" },
          },
        },
        InteractExecuteRequest: {
          type: "object",
          properties: {
            url: { type: "string", format: "uri" },
            actions: { type: "array", items: { $ref: "#/components/schemas/Action" } },
          },
        },
        QueryRequest: {
          type: "object",
          required: ["query"],
          properties: { query: { type: "string" } },
        },
      },
    },
  };
}

/** Paths that must exist so `/docs` cannot drift from the Worker router. */
export const REQUIRED_OPENAPI_PATHS = [
  "/",
  "/healthz",
  "/readyz",
  "/docs",
  "/openapi.json",
  "/mcp",
  "/admin/keys",
  "/v2/scrape",
  "/v2/crawl",
  "/v2/crawl/params-preview",
  "/v2/crawl/active",
  "/v2/crawl/{id}",
  "/v2/crawl/{id}/errors",
  "/v2/map",
  "/v2/batch/scrape",
  "/v2/batch/scrape/{id}",
  "/v2/batch/scrape/{id}/errors",
  "/v2/extract",
  "/v2/extract/{id}",
  "/v2/search",
  "/v2/search/research/papers",
  "/v2/search/developer",
  "/v2/agent",
  "/v2/agent/{jobId}",
  "/v2/parse",
  "/v2/interact",
  "/v2/interact/{sessionId}/execute",
  "/v2/interact/{sessionId}",
  "/v2/monitor",
  "/v2/monitor/{monitorId}",
  "/v2/monitor/{monitorId}/run",
  "/v2/monitor/{monitorId}/checks",
  "/v2/team/credit-usage",
  "/v2/team/credit-usage/historical",
  "/v2/team/token-usage",
  "/v2/team/token-usage/historical",
  "/v2/team/queue-status",
  "/v2/team/activity",
  "/v2/team/threat-protection",
  "/v2/feedback",
  "/v2/support/ask",
] as const;
