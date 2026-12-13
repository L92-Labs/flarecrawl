import { describe, expect, it } from "vitest";
import { robotsAllowed } from "../../src/core/robots";

describe("robotsAllowed", () => {
  it("allows example.com root", async () => {
    const r = await robotsAllowed("https://example.com/");
    expect(r.allowed).toBe(true);
    expect(r.crawlDelayMs).toBeGreaterThan(0);
  }, 10_000);
});
