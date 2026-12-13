import { describe, expect, it } from "vitest";
import { openApiSpec, REQUIRED_OPENAPI_PATHS } from "../../src/openapi";

describe("openApiSpec", () => {
  const spec = openApiSpec("https://flarecrawl.test");

  it("is OpenAPI 3.1 with this Worker as the server", () => {
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBe("Flarecrawl API");
    expect(spec.servers[0]?.url).toBe("https://flarecrawl.test");
  });

  it("documents every public route", () => {
    for (const path of REQUIRED_OPENAPI_PATHS) {
      expect(spec.paths[path], path).toBeTruthy();
    }
  });

  it("requires Bearer auth on scrape and admin token on key mint", () => {
    const scrape = spec.paths["/v2/scrape"] as { post: { security: unknown } };
    const admin = spec.paths["/admin/keys"] as { post: { security: unknown } };
    expect(scrape.post.security).toEqual([{ bearerAuth: [] }]);
    expect(admin.post.security).toEqual([{ adminAuth: [] }]);
  });
});
