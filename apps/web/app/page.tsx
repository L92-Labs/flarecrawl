import Link from "next/link";
import { FirstRequest } from "../components/first-request";
import { SiteNav } from "../components/site-nav";

const API =
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8787";

/** Tools registered in apps/api/src/mcp.ts, in registration order. */
const MCP_TOOLS = [
  "scrape",
  "crawl",
  "check_crawl_status",
  "map",
  "extract",
  "search",
  "agent",
  "check_agent_status",
  "batch_scrape",
];

/** The endpoint index returned by GET / (apps/api/src/routes/root.ts), with OpenAPI summaries. */
const ENDPOINTS = [
  { path: "/v2/scrape", summary: "Scrape a URL" },
  { path: "/v2/crawl", summary: "Start a crawl" },
  { path: "/v2/map", summary: "Discover links" },
  { path: "/v2/search", summary: "Search the web (DuckDuckGo HTML)" },
  { path: "/v2/extract", summary: "Start structured extract" },
  { path: "/v2/batch/scrape", summary: "Start a batch scrape" },
  { path: "/v2/agent", summary: "Start a research agent job" },
  { path: "/v2/parse", summary: "Parse a URL or uploaded file" },
  { path: "/mcp", summary: "MCP JSON-RPC (streamable HTTP)" },
];

export default function Page() {
  return (
    <>
      <div className="shell">
        <SiteNav apiDocs={`${API}/docs`} />
        <section className="hero">
          <h1 className="hero-brand">
            Flare<span>crawl</span>
          </h1>
          <div className="hero-copy">
            <p className="hero-line">
              Scrape, crawl, map, and extract the open web — Firecrawl-shaped
              <code> /v2 </code> on Cloudflare, with Rust WASM extract and Workers AI
              OCR. Try it live in the playground.
            </p>
            <div className="hero-cta">
              <Link className="btn btn-primary" href="/playground">
                Open playground
              </Link>
              <a className="btn btn-ghost" href={`${API}/docs`}>
                API docs
              </a>
            </div>
          </div>
          <FirstRequest api={API} />
        </section>

        <section className="section">
          <h2>Why teams switch</h2>
          <p className="lead">
            Same scrape / crawl / map / extract surface — without leaving
            Cloudflare.
          </p>
          <div className="features">
            {/* Pipeline names: apps/api/src/core/scrape.ts calling @flarecrawl/extract-wasm (apps/api/src/html.ts). */}
            <article className="feature">
              <div className="feature-text">
                <h3>Rust extract</h3>
                <p>
                  Main-content density scoring and markdown fidelity inside the
                  Worker via WASM — not a sidecar fleet.
                </p>
              </div>
              <div className="feature-visual">
                <p className="pipeline">
                  <span className="chip">html</span>
                  <span className="pipe-arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="chip chip-accent">stripChrome</span>
                  <span className="pipe-arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="chip chip-accent">extractPage</span>
                  <span className="pipe-arrow" aria-hidden="true">
                    →
                  </span>
                  <span className="chip">markdown</span>
                </p>
                <p className="feature-note">
                  Default scrape path through{" "}
                  <code>@flarecrawl/extract-wasm</code>.
                </p>
              </div>
            </article>

            {/* Order and score threshold: apps/api/src/renderers/router.ts (ADR-0003). */}
            <article className="feature">
              <div className="feature-text">
                <h3>Renderer ladder</h3>
                <p>
                  Fetch → Kitesurf → Browser Run. Escalate only when the page
                  needs it.
                </p>
              </div>
              <div className="feature-visual">
                <ol className="ladder" aria-label="Renderer ladder, strategy auto">
                  <li>
                    <strong>Fetch</strong>
                    <code>fetch</code>
                  </li>
                  <li>
                    <strong>Kitesurf</strong>
                    <code>kitesurf</code>
                  </li>
                  <li>
                    <strong>Browser Run</strong>
                    <code>browser</code>
                  </li>
                </ol>
                <p className="feature-note">
                  <code>strategy: &quot;auto&quot;</code> escalates when the content
                  score is under 0.5.
                </p>
              </div>
            </article>

            {/* One key for HTTP and MCP: docs/adr/0004-api-keys.md. Tool names: apps/api/src/mcp.ts. */}
            <article className="feature">
              <div className="feature-text">
                <h3>Agent-ready</h3>
                <p>
                  Bearer <code>fc-…</code> keys, MCP at <code>/mcp</code>, OCR
                  when the PDF is a scan.
                </p>
              </div>
              <div className="feature-visual">
                <p className="evidence">
                  <span className="evidence-key">Authorization:</span> Bearer fc-…
                </p>
                <ul className="chips" aria-label="MCP tools">
                  {MCP_TOOLS.map((tool) => (
                    <li key={tool} className="chip chip-accent">
                      {tool}
                    </li>
                  ))}
                </ul>
                <p className="feature-note">
                  Same key for <code>/v2</code> and <code>/mcp</code>.
                </p>
              </div>
            </article>

            {/* The index GET / returns: apps/api/src/routes/root.ts. Summaries: apps/api/src/openapi.ts. */}
            <article className="feature">
              <div className="feature-text">
                <h3>Endpoints</h3>
                <p>
                  <code>GET /</code> returns this index.
                </p>
              </div>
              <div className="feature-visual">
                <ul className="endpoints">
                  {ENDPOINTS.map((endpoint) => (
                    <li key={endpoint.path}>
                      <span className="method">POST</span>
                      <code>{endpoint.path}</code>
                      <span className="endpoint-summary">{endpoint.summary}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          </div>
        </section>
      </div>

      <section className="cta-band" aria-labelledby="cta-heading">
        <div className="shell cta-row">
          <div>
            <h2 id="cta-heading">Try it live in the playground.</h2>
            <p className="cta-request">
              <span className="method">POST</span>
              <span className="request-mono">/v2/scrape</span>
              <span className="cta-base">{API}</span>
            </p>
          </div>
          <div className="cta-actions">
            <Link className="btn btn-primary" href="/playground">
              Open playground
            </Link>
            <a className="btn btn-ghost" href={`${API}/docs`}>
              API docs
            </a>
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="shell footer-row">
          <span>Flarecrawl · Cloudflare-native web data API</span>
          <span className="mono">POST /v2/scrape</span>
        </div>
      </footer>
    </>
  );
}
