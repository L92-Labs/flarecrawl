import { describe, expect, it } from "vitest";
import {
  isStreamingHost,
  looksLikeDirectMedia,
} from "../../src/core/media";

describe("media helpers", () => {
  it("detects streaming hosts and direct media URLs", () => {
    expect(isStreamingHost("https://www.youtube.com/watch?v=1")).toBe(true);
    expect(isStreamingHost("https://example.com/a.mp3")).toBe(false);
    expect(looksLikeDirectMedia("https://cdn.example.com/talk.mp3")).toBe(true);
    expect(looksLikeDirectMedia("https://example.com/page", "text/html")).toBe(false);
    expect(looksLikeDirectMedia("https://example.com/x", "audio/mpeg")).toBe(true);
  });
});
