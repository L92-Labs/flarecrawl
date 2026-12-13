export type JobKind = "crawl" | "batch" | "extract" | "agent" | "monitor";

export type CrawlQueueMessage = {
  kind?: JobKind;
  jobId: string;
  url?: string;
  depth?: number;
};

export type ApiKeyRecord = {
  id: string;
  prefix: string;
  name: string | null;
};

export type NormalizedWebhook = {
  url: string;
  headers?: Record<string, string>;
  metadata?: Record<string, unknown>;
  events?: string[];
};
