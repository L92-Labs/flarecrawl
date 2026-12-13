export type Format =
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

export async function init(_opts?: unknown): Promise<void> {}
export default init;
export function initSync(_opts?: unknown): void {}
export function toMarkdownBytes(_bytes: Uint8Array, _format?: Format | null): string {
  return "";
}
export function formatFromBytes(_bytes: Uint8Array): Format | undefined {
  return undefined;
}
export function formatFromPath(_path: string): Format | undefined {
  return undefined;
}
