/**
 * Sniff whether bytes are an anydoc-supported document without loading WASM.
 * Magic + MIME + filename only — ZIP office files need an extension or MIME.
 */
export type AnydocFormat =
  | "doc"
  | "docx"
  | "odt"
  | "pdf"
  | "ppt"
  | "pptx"
  | "rtf"
  | "epub"
  | "xlsx"
  | "ods"
  | "odp"
  | "csv";

const MIME_TO_FORMAT: Record<string, AnydocFormat> = {
  "application/pdf": "pdf",
  "application/x-pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.ms-word": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/rtf": "rtf",
  "text/rtf": "rtf",
  "application/epub+zip": "epub",
  "application/vnd.ms-excel": "xlsx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.oasis.opendocument.presentation": "odp",
  "text/csv": "csv",
  "application/csv": "csv",
};

const EXT_TO_FORMAT: Record<string, AnydocFormat> = {
  pdf: "pdf",
  doc: "doc",
  docm: "doc",
  docx: "docx",
  odt: "odt",
  ppt: "ppt",
  pptm: "ppt",
  pptx: "pptx",
  ppsx: "pptx",
  rtf: "rtf",
  epub: "epub",
  xls: "xlsx",
  xlsm: "xlsx",
  xlsx: "xlsx",
  ods: "ods",
  odp: "odp",
  csv: "csv",
};

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export function hintFromMime(mime?: string | null): AnydocFormat | undefined {
  if (!mime) return undefined;
  const base = mime.split(";", 1)[0]?.trim().toLowerCase();
  return base ? MIME_TO_FORMAT[base] : undefined;
}

export function hintFromFilename(filename?: string | null): AnydocFormat | undefined {
  if (!filename) return undefined;
  const base = filename.split("?")[0]?.split("#")[0] ?? filename;
  const dot = base.lastIndexOf(".");
  if (dot < 0) return undefined;
  return EXT_TO_FORMAT[base.slice(dot + 1).toLowerCase()];
}

export function hintFromMagic(bytes: Uint8Array): AnydocFormat | undefined {
  if (isPdf(bytes)) return "pdf";
  if (isRtf(bytes)) return "rtf";
  return undefined;
}

export function shouldConvertDocument(
  bytes: Uint8Array,
  mime?: string | null,
  filename?: string | null,
): boolean {
  if (hintFromMagic(bytes)) return true;
  if (hintFromMime(mime)) return true;
  if (hintFromFilename(filename)) return true;
  return isOle(bytes);
}

export function filenameFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname;
    const name = path.split("/").pop();
    return name ? decodeURIComponent(name) : path;
  } catch {
    return url;
  }
}

export function wrapMarkdownHtml(markdown: string, title: string): string {
  return `<!doctype html><html><head><title>${escapeHtml(title)}</title></head><body><pre>${escapeHtml(markdown)}</pre></body></html>`;
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

function isRtf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x7b && bytes[1] === 0x5c && bytes[2] === 0x72 && bytes[3] === 0x74 && bytes[4] === 0x66;
}

function isOle(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}
