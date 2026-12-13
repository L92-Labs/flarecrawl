import { describe, expect, it } from "vitest";
import {
  filenameFromUrl,
  hintFromFilename,
  hintFromMagic,
  hintFromMime,
  shouldConvertDocument,
} from "../../src/core/document-kind";

describe("document-kind", () => {
  it("sniffs PDF magic and MIME", () => {
    const pdf = new TextEncoder().encode("%PDF-1.4\n");
    expect(hintFromMagic(pdf)).toBe("pdf");
    expect(hintFromMime("application/pdf; charset=binary")).toBe("pdf");
    expect(shouldConvertDocument(pdf, "application/octet-stream", "x.bin")).toBe(true);
  });

  it("maps office extensions and ignores HTML", () => {
    expect(hintFromFilename("https://x.test/report.DOCX")).toBe("docx");
    expect(hintFromFilename("deck.pptx")).toBe("pptx");
    expect(hintFromFilename("book.epub")).toBe("epub");
    expect(hintFromMime("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(
      "xlsx",
    );
    expect(hintFromFilename("sheet.csv")).toBe("csv");
    expect(shouldConvertDocument(new TextEncoder().encode("a,b\n1,2\n"), "text/csv", "sheet.csv")).toBe(
      true,
    );
    const html = new TextEncoder().encode("<!doctype html>");
    expect(shouldConvertDocument(html, "text/html", "index.html")).toBe(false);
  });

  it("treats OLE compound files as documents", () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);
    expect(shouldConvertDocument(ole, "application/octet-stream", "memo.bin")).toBe(true);
  });

  it("pulls a filename from a URL path", () => {
    expect(filenameFromUrl("https://cdn.example/files/Hello%20World.pdf?x=1")).toBe("Hello World.pdf");
  });
});
