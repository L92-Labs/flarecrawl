/**
 * Public HTTP URL policy. Blocks non-http(s) schemes, credentials in URLs,
 * private/link-local/metadata hosts, and encoded/mapped IP forms. Fetch
 * helpers re-validate every redirect hop so a public URL cannot bounce
 * into RFC1918 or IPv6 ULA space.
 */
export class UrlPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UrlPolicyError";
  }
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const MAX_REDIRECTS = 5;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.google",
  "metadata.internal",
  "kubernetes.default",
  "kubernetes.default.svc",
]);

export function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlPolicyError("invalid url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UrlPolicyError("only http and https urls are allowed");
  }
  if (url.username || url.password) {
    throw new UrlPolicyError("urls with userinfo are not allowed");
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) throw new UrlPolicyError("invalid url");
  if (isBlockedHost(host)) {
    throw new UrlPolicyError("private or local hosts are not allowed");
  }
  return url;
}

export async function fetchPublicHttp(
  raw: string,
  init: RequestInit = {},
  fetchImpl: FetchLike = fetch.bind(globalThis),
): Promise<{ response: Response; url: URL }> {
  let current = assertPublicHttpUrl(raw);
  const { redirect: _ignored, ...rest } = init;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetchImpl(current.toString(), { ...rest, redirect: "manual" });
    if (!REDIRECT_STATUS.has(response.status)) {
      return { response, url: current };
    }
    const location = response.headers.get("location");
    if (!location) return { response, url: current };
    current = assertPublicHttpUrl(new URL(location, current).toString());
  }
  throw new UrlPolicyError("too many redirects");
}

export function sameOrigin(a: string, b: string, includeSubdomains = false): boolean {
  const left = new URL(a);
  const right = new URL(b);
  if (left.protocol !== right.protocol) return false;
  if (left.host === right.host) return true;
  if (!includeSubdomains) return false;
  return right.hostname.endsWith(`.${left.hostname}`) || left.hostname.endsWith(`.${right.hostname}`);
}

export function normalizeUrl(raw: string, ignoreQuery = false): string {
  const url = new URL(raw);
  url.hash = "";
  if (ignoreQuery) url.search = "";
  if ((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443")) {
    url.port = "";
  }
  return url.toString();
}

function isBlockedHost(host: string): boolean {
  if (
    BLOCKED_HOSTS.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".metadata.google.internal")
  ) {
    return true;
  }

  const ipv4 = parseIPv4(host);
  if (ipv4 !== null) return isPrivateV4(ipv4);

  const ipv6 = parseIPv6(host);
  if (ipv6 !== null) return isPrivateV6(ipv6);

  return false;
}

/** Returns a 32-bit IPv4, or null if `host` is not an IPv4 form. Ambiguous dotted forms are treated as blocked (0). */
function parseIPv4(host: string): number | null {
  if (/^\d+$/.test(host)) {
    const n = Number(host);
    if (n >= 0 && n <= 0xffffffff) return n >>> 0;
    return 0;
  }
  if (/^0x[0-9a-f]+$/i.test(host)) {
    const n = Number(host);
    if (Number.isFinite(n) && n >= 0 && n <= 0xffffffff) return n >>> 0;
    return 0;
  }
  const parts = host.split(".");
  if (!parts.every((part) => /^\d+$/.test(part))) return null;
  if (parts.length < 4) return 0;
  if (parts.length > 4) return null;
  if (parts.some((part) => part.length > 1 && part.startsWith("0"))) return 0;
  const bytes = parts.map(Number);
  if (bytes.some((byte) => byte > 255)) return 0;
  return (((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0);
}

function isPrivateV4(ip: number): boolean {
  const a = (ip >>> 24) & 0xff;
  const b = (ip >>> 16) & 0xff;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function parseIPv6(host: string): number[] | null {
  if (!host.includes(":")) return null;
  let value = host.toLowerCase();
  const lastColon = value.lastIndexOf(":");
  const tail = value.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIPv4(tail);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    value = `${value.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const split = (piece: string) => (piece === "" ? [] : piece.split(":"));
  const head = split(halves[0] ?? "");
  const rest = halves.length === 2 ? split(halves[1] ?? "") : [];
  const missing = 8 - head.length - rest.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    out.push(parseInt(group, 16));
  }
  return out;
}

function isPrivateV6(groups: number[]): boolean {
  const allZero = groups.every((group) => group === 0);
  if (allZero) return true;
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true;
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  if ((groups[0] & 0xff00) === 0xff00) return true;
  const mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (mapped) return isPrivateV4(((groups[6] & 0xffff) << 16 | (groups[7] & 0xffff)) >>> 0);
  const nat64 = groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((group) => group === 0);
  if (nat64) return isPrivateV4(((groups[6] & 0xffff) << 16 | (groups[7] & 0xffff)) >>> 0);
  return false;
}
