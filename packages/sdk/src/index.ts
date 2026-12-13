import type {
  AgentRequest,
  BatchScrapeRequest,
  CrawlRequest,
  CrawlStatusResponse,
  ExtractRequest,
  InteractRequest,
  MapRequest,
  MapResponse,
  MonitorCreateRequest,
  ParseRequest,
  ScrapeData,
  ScrapeRequest,
  SearchRequest,
  SearchResponse,
} from "@flarecrawl/shared";

export type FlarecrawlClientOptions = {
  apiUrl: string;
  apiKey: string;
};

export class FlarecrawlError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "FlarecrawlError";
  }
}

export class Flarecrawl {
  constructor(private readonly opts: FlarecrawlClientOptions) {}

  scrape(body: ScrapeRequest): Promise<{ success: true; data: ScrapeData }> {
    return this.post("/v2/scrape", body);
  }

  crawl(body: CrawlRequest): Promise<{ success: true; id: string; url: string }> {
    return this.post("/v2/crawl", body);
  }

  crawlStatus(id: string): Promise<CrawlStatusResponse> {
    return this.get(`/v2/crawl/${id}`);
  }

  cancelCrawl(id: string): Promise<{ success: true; status: string }> {
    return this.del(`/v2/crawl/${id}`);
  }

  crawlErrors(id: string): Promise<{ success: true; errors: unknown[] }> {
    return this.get(`/v2/crawl/${id}/errors`);
  }

  map(body: MapRequest): Promise<MapResponse> {
    return this.post("/v2/map", body);
  }

  startBatchScrape(body: BatchScrapeRequest): Promise<{ success: true; id: string; url: string }> {
    return this.post("/v2/batch/scrape", body);
  }

  batchScrapeStatus(id: string): Promise<CrawlStatusResponse> {
    return this.get(`/v2/batch/scrape/${id}`);
  }

  extract(body: ExtractRequest): Promise<{ success: true; id: string; url: string }> {
    return this.post("/v2/extract", body);
  }

  extractStatus(id: string): Promise<{ success: true; status: string; data: unknown }> {
    return this.get(`/v2/extract/${id}`);
  }

  search(body: SearchRequest): Promise<SearchResponse> {
    return this.post("/v2/search", body);
  }

  agent(body: AgentRequest): Promise<{ success: true; id: string; url: string }> {
    return this.post("/v2/agent", body);
  }

  agentStatus(id: string): Promise<{ success: true; status: string; data: unknown }> {
    return this.get(`/v2/agent/${id}`);
  }

  parse(body: ParseRequest): Promise<{ success: true; data: ScrapeData }> {
    return this.post("/v2/parse", body);
  }

  interact(body: InteractRequest): Promise<{ success: true; id: string; data: ScrapeData }> {
    return this.post("/v2/interact", body);
  }

  createMonitor(body: MonitorCreateRequest): Promise<{ success: true; id: string }> {
    return this.post("/v2/monitor", body);
  }

  creditUsage(): Promise<{ success: true; data: unknown }> {
    return this.get("/v2/team/credit-usage");
  }

  private async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "GET" });
  }

  private async del<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "DELETE" });
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const res = await fetch(`${this.opts.apiUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.opts.apiKey}`,
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new FlarecrawlError(res.status, text.slice(0, 400));
    }
    return (await res.json()) as T;
  }
}
