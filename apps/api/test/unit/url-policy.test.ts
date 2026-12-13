import { describe, expect, it } from "vitest";
import {
  assertPublicHttpUrl,
  fetchPublicHttp,
  normalizeUrl,
  sameOrigin,
  UrlPolicyError,
} from "../../src/url-policy";

describe("assertPublicHttpUrl", () => {
  it("accepts public https urls", () => {
    expect(assertPublicHttpUrl("https://example.com/path").hostname).toBe("example.com");
  });

  it("rejects localhost", () => {
    expect(() => assertPublicHttpUrl("http://localhost/secret")).toThrow(UrlPolicyError);
  });

  it("rejects rfc1918 addresses", () => {
    expect(() => assertPublicHttpUrl("http://192.168.1.10/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://10.0.0.5/")).toThrow(UrlPolicyError);
  });

  it("rejects file and javascript schemes", () => {
    expect(() => assertPublicHttpUrl("file:///etc/passwd")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("javascript:alert(1)")).toThrow(UrlPolicyError);
  });

  it("rejects userinfo, decimal/hex IPv4, IPv6 ULA, and mapped loopback", () => {
    expect(() => assertPublicHttpUrl("https://user:pass@example.com/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://2130706433/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://127.1/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://[::1]/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://[fc00::1]/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://[fe80::1]/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://[::ffff:127.0.0.1]/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://[::ffff:10.0.0.1]/")).toThrow(UrlPolicyError);
  });

  it("rejects .internal and metadata hosts", () => {
    expect(() => assertPublicHttpUrl("http://foo.internal/")).toThrow(UrlPolicyError);
    expect(() => assertPublicHttpUrl("http://metadata.google.internal/")).toThrow(UrlPolicyError);
  });
});

describe("fetchPublicHttp", () => {
  it("revalidates redirect targets and refuses a hop to a private host", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "https://example.com/go") {
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } });
      }
      return new Response("ok", { status: 200 });
    };
    await expect(
      fetchPublicHttp("https://example.com/go", {}, fetchImpl),
    ).rejects.toBeInstanceOf(UrlPolicyError);
  });

  it("follows a public redirect", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "https://example.com/go") {
        return new Response(null, { status: 302, headers: { location: "https://example.com/ok" } });
      }
      return new Response("ok", { status: 200 });
    };
    const { response, url } = await fetchPublicHttp("https://example.com/go", {}, fetchImpl);
    expect(response.status).toBe(200);
    expect(url.pathname).toBe("/ok");
  });
});

describe("sameOrigin", () => {
  it("matches host+protocol", () => {
    expect(sameOrigin("https://a.example/x", "https://a.example/y")).toBe(true);
    expect(sameOrigin("https://a.example/x", "https://b.example/y")).toBe(false);
  });

  it("optionally includes subdomains", () => {
    expect(sameOrigin("https://example.com/", "https://docs.example.com/", true)).toBe(true);
  });
});

describe("normalizeUrl", () => {
  it("strips hash and default ports", () => {
    expect(normalizeUrl("https://example.com:443/a#frag")).toBe("https://example.com/a");
  });
});
