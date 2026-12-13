import type { ExecutionTraceStep, FormatName, ScrapeAction, Strategy } from "@flarecrawl/shared";

export type RenderRequest = {
  url: string;
  formats: FormatName[];
  headers?: Record<string, string>;
  timeoutMs?: number;
  waitForMs?: number;
  jsonOptions?: { schema?: Record<string, unknown>; prompt?: string };
  actions?: ScrapeAction[];
  parsers?: Array<string | Record<string, unknown>>;
};

export type RenderResult = {
  statusCode: number;
  contentType: string | null;
  html: string;
  markdown?: string;
  links?: string[];
  screenshot?: string;
  json?: unknown;
  title?: string | null;
  description?: string | null;
  /** True when markdown came from anydoc (PDF/office), not HTML extraction. */
  nativeMarkdown?: boolean;
  tier: Strategy;
  trace: ExecutionTraceStep[];
};

export interface RendererProvider {
  readonly name: Strategy;
  supports(req: RenderRequest): boolean;
  render(req: RenderRequest): Promise<RenderResult>;
}

export type BrowserBinding = {
  quickAction?: (
    action: string,
    options: Record<string, unknown>,
  ) => Promise<Response>;
};

export function asBrowserBinding(value: unknown): BrowserBinding | null {
  if (value && typeof value === "object" && "quickAction" in value) {
    return value as BrowserBinding;
  }
  return null;
}

export async function readQuickAction(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function envelopeResult(payload: unknown): unknown {
  if (payload && typeof payload === "object" && "result" in payload) {
    return (payload as { result: unknown }).result;
  }
  return payload;
}
