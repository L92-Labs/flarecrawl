import { describe, expect, it } from "vitest";
import { isImageBytes, parserOcrOptions } from "../../src/core/ocr";

describe("ocr helpers", () => {
  it("detects png magic", () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(isImageBytes(png)).toBe(true);
  });

  it("parses ocr parser options", () => {
    expect(parserOcrOptions([{ type: "pdf", mode: "ocr", maxPages: 3 }])).toEqual({
      wantsOcr: true,
      maxPages: 3,
    });
    expect(parserOcrOptions([{ type: "pdf", mode: "fast" }]).wantsOcr).toBe(false);
  });
});
