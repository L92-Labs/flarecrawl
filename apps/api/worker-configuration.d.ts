declare namespace Cloudflare {
  interface Env {
    CACHE: KVNamespace;
    DATA: R2Bucket;
    DB: D1Database;
    CRAWL_QUEUE: Queue;
    BROWSER?: Fetcher;
    AI?: import("./src/config").AiBinding;
    CORS_ORIGINS: string;
    ADMIN_TOKEN?: string;
  }
}

interface Env extends Cloudflare.Env {}
