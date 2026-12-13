import type { Metadata } from "next";
import { SiteNav } from "../../components/site-nav";
import { PlaygroundClient } from "../../components/playground-client";

export const metadata: Metadata = {
  title: "Playground",
};

const API =
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8787";

export default function PlaygroundPage() {
  return (
    <div className="shell">
      <SiteNav apiDocs={`${API}/docs`} />
      <header className="playground-head">
        <div>
          <h1>Playground</h1>
          <p>
            Public demo — rate-limited per IP. Requests proxy through the Worker
            so your browser never sees the API key. For higher limits,{" "}
            <a href="https://github.com/L92-Labs/flarecrawl">
              self-host
            </a>{" "}
            or call the API with your own <code>fc-</code> key.
          </p>
        </div>
      </header>
      <PlaygroundClient />
    </div>
  );
}
