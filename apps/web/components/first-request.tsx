import { useId } from "react";
import { CopyButton } from "./copy-button";

/**
 * The first request a developer makes, rendered as real text (no image, no mock UI).
 * - Route, auth header, example body: apps/api/src/openapi.ts ("/v2/scrape"),
 *   apps/api/src/routes/v2.ts, apps/api/src/keys.ts (`fc-` key prefix).
 * - Response: packages/shared/src/schemas.ts (ScrapeResponse, ScrapeData,
 *   PageMetadata) in the order apps/api/src/core/scrape.ts builds it: `metadata`
 *   first, then the requested formats. Values are illustrative and trimmed.
 */
export function FirstRequest({ api }: { api: string }) {
  const requestId = useId();
  const request = [
    `API="${api}"`,
    `curl -sS -X POST "$API/v2/scrape" \\`,
    `  -H "Authorization: Bearer fc-…" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{`,
    `    "url": "https://example.com/",`,
    `    "formats": ["markdown"]`,
    `  }'`,
  ].join("\n");
  const response = [
    `{`,
    `  "success": true,`,
    `  "data": {`,
    `    "metadata": {`,
    `      "title": "Example Domain",`,
    `      "sourceURL": "https://example.com/",`,
    `      "statusCode": 200`,
    `    },`,
    `    "markdown": "# Example Domain\\n\\n…"`,
    `  }`,
    `}`,
  ].join("\n");

  return (
    <div className="panel request">
      <div className="request-part">
        <div className="request-head">
          <span className="method">POST</span>
          <span className="request-mono">/v2/scrape</span>
          <CopyButton targetId={requestId} subject="request" />
        </div>
        <pre id={requestId} className="request-code">
          {highlight(request)}
        </pre>
      </div>
      <div className="request-part">
        <div className="request-head">
          <span className="method">200</span>
          <span className="request-mono request-muted">application/json</span>
          <span className="request-note">Example response, trimmed</span>
        </div>
        <pre className="request-code">{highlight(response)}</pre>
      </div>
    </div>
  );
}

/**
 * Two tones only: quoted values take the accent colour, keys and shell syntax stay in page text.
 * A quoted string followed by a colon is a JSON key, not a value.
 */
function highlight(text: string) {
  const parts = text.split(/("[^"\n]*"|'[^'\n]*')/g);
  return parts.map((part, index) => {
    if (index % 2 === 0 || /^\s*:/.test(parts[index + 1] ?? "")) return part;
    return (
      <span key={index} className="request-str">
        {part}
      </span>
    );
  });
}
