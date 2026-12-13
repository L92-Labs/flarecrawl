interface CloudflareEnv {
  CF_ACCESS_AUD: string;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_JWKS_URL: string;
  FLARECRAWL_API_URL: string;
  FLARECRAWL_PLAYGROUND_KEY: string;
  ADMIN_TOKEN: string;
  NEXT_PUBLIC_API_URL: string;
  /** Public playground requests per minute per IP (default 20). */
  PLAYGROUND_RATE_LIMIT_PER_MIN?: string;
  ASSETS?: Fetcher;
  DATA?: R2Bucket;
  NEXT_INC_CACHE_R2_BUCKET?: R2Bucket;
}
