import { describe, expect, it } from "vitest";
import { generateApiKey, hashApiKey, hashesMatch, timingSafeEqual } from "../../src/keys";

describe("keys", () => {
  it("generates fc- prefixed secrets", () => {
    const key = generateApiKey();
    expect(key.startsWith("fc-")).toBe(true);
    expect(key.length).toBeGreaterThan(20);
  });

  it("hashes deterministically and compares in constant time", async () => {
    const key = "fc-test-secret";
    const digest = await hashApiKey(key);
    expect(digest).toHaveLength(64);
    expect(await hashesMatch(key, digest)).toBe(true);
    expect(await hashesMatch("fc-other", digest)).toBe(false);
  });

  it("timingSafeEqual rejects length mismatch", () => {
    expect(timingSafeEqual("aa", "a")).toBe(false);
    expect(timingSafeEqual("ab", "ab")).toBe(true);
  });
});
