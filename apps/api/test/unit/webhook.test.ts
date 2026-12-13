import { describe, expect, it, vi } from "vitest";
import { emitWebhook, normalizeWebhook } from "../../src/core/webhook";
import { UrlPolicyError } from "../../src/url-policy";

describe("normalizeWebhook", () => {
  it("rejects private destinations", () => {
    expect(() => normalizeWebhook("http://127.0.0.1/hook")).toThrow(UrlPolicyError);
    expect(() => normalizeWebhook({ url: "http://192.168.0.9/hook" })).toThrow(UrlPolicyError);
  });

  it("strips hop-by-hop and forwarding headers", () => {
    const hook = normalizeWebhook({
      url: "https://example.com/hook",
      headers: {
        Host: "evil.example",
        Authorization: "Bearer keep",
        "X-Forwarded-For": "1.1.1.1",
      },
    });
    expect(hook?.headers).toEqual({ Authorization: "Bearer keep" });
  });
});

describe("emitWebhook", () => {
  it("posts without following redirects", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("manual");
      expect(init?.headers).not.toMatchObject({ Host: "evil.example" });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    await emitWebhook({ url: "https://example.com/hook", headers: { Host: "evil.example" } }, "crawl.completed", {
      id: "job",
    }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("swallows private stored destinations instead of fetching them", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    await emitWebhook({ url: "http://169.254.169.254/latest" }, "crawl.completed", { id: "job" }, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
