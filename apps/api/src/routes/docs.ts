/**
 * Public API docs: OpenAPI JSON + Swagger UI.
 *
 * UI assets load from jsDelivr so the Worker bundle stays small (anydoc WASM
 * already dominates size). The spec itself is generated in-process.
 */
import { Hono } from "hono";
import { openApiSpec } from "../openapi";
import type { AppContext } from "../middleware";

export const docs = new Hono<AppContext>();

docs.get("/openapi.json", (c) => {
  const origin = new URL(c.req.url).origin;
  return c.json(openApiSpec(origin), 200, {
    "cache-control": "public, max-age=60",
  });
});

docs.get("/docs", (c) => {
  const specUrl = new URL("/openapi.json", c.req.url).toString();
  return c.html(swaggerHtml(specUrl));
});

function swaggerHtml(specUrl: string): string {
  const safeUrl = specUrl.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Flarecrawl API</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.27.1/swagger-ui.css" />
  <style>
    body { margin: 0; background: #0b1020; }
    .topbar { display: none; }
    .swagger-ui .info { margin: 24px 0; }
    .swagger-ui .info .title { color: #e7ebf5; }
    .swagger-ui .info p, .swagger-ui .info li, .swagger-ui .info a { color: #c5cce0; }
    .swagger-ui { font-family: ui-sans-serif, system-ui, sans-serif; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.27.1/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: "${safeUrl}",
      dom_id: "#swagger-ui",
      deepLinking: true,
      filter: true,
      persistAuthorization: true,
      tryItOutEnabled: true,
      displayRequestDuration: true,
      defaultModelsExpandDepth: 1,
      defaultModelExpandDepth: 2,
    });
  </script>
</body>
</html>`;
}
