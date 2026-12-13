/**
 * Direct-media transcription via Workers AI Whisper.
 * YouTube/streaming pages are not supported (no residential/proxy pipeline yet).
 */
import type { AppEnv } from "../config";
import { assertPublicHttpUrl } from "../url-policy";
import { badRequest, serviceUnavailable } from "../errors";

export const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const MEDIA_CREDITS = 5;

const AUDIO_EXT = /\.(mp3|wav|m4a|ogg|flac|webm|aac)(?:\?|#|$)/i;
const VIDEO_EXT = /\.(mp4|webm|mov|mkv|m4v)(?:\?|#|$)/i;

const STREAM_HOSTS = [
  "youtube.com",
  "youtu.be",
  "www.youtube.com",
  "m.youtube.com",
  "vimeo.com",
  "www.vimeo.com",
  "tiktok.com",
  "www.tiktok.com",
];

export type MediaTranscript = {
  text: string | null;
  kind: "audio" | "video" | null;
  warning?: string;
};

function hostBlocked(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return STREAM_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function kindFromMime(mime: string | null): "audio" | "video" | null {
  if (!mime) return null;
  const base = mime.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (base.startsWith("audio/")) return "audio";
  if (base.startsWith("video/")) return "video";
  return null;
}

function kindFromUrl(url: string): "audio" | "video" | null {
  if (AUDIO_EXT.test(url)) return "audio";
  if (VIDEO_EXT.test(url)) return "video";
  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function extractTranscript(response: unknown): string {
  if (typeof response === "string") return response;
  if (response && typeof response === "object") {
    const obj = response as Record<string, unknown>;
    if (typeof obj.text === "string") return obj.text;
    if (typeof obj.transcript === "string") return obj.transcript;
    if (typeof obj.result === "string") return obj.result;
  }
  return "";
}

/** Transcribe a direct audio/video file URL with Whisper. */
export async function transcribeMediaUrl(
  env: AppEnv,
  rawUrl: string,
): Promise<MediaTranscript> {
  const url = assertPublicHttpUrl(rawUrl).toString();
  if (hostBlocked(url)) {
    return {
      text: null,
      kind: null,
      warning:
        "audio/video for YouTube/streaming hosts is not supported yet (direct media URLs only; proxy later)",
    };
  }

  if (!env.AI?.run) {
    throw serviceUnavailable("Workers AI is not bound; media transcription unavailable");
  }

  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "Flarecrawl/0.1 (+https://crawl.l92-labs.com)" },
    });
  } catch (error) {
    throw badRequest("failed to fetch media URL");
  }
  if (!res.ok) {
    throw badRequest(`media fetch failed: HTTP ${res.status}`);
  }

  const mime = res.headers.get("content-type");
  const kind = kindFromMime(mime) ?? kindFromUrl(url);
  if (!kind) {
    return {
      text: null,
      kind: null,
      warning:
        "URL is not a direct audio/video file (expected audio/* or video/* Content-Type)",
    };
  }

  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength === 0) {
    return { text: null, kind, warning: "empty media body" };
  }
  if (buf.byteLength > MEDIA_MAX_BYTES) {
    throw badRequest(`media exceeds ${MEDIA_MAX_BYTES} byte limit`, {
      bytes: buf.byteLength,
    });
  }

  try {
    const response = await env.AI.run(WHISPER_MODEL, {
      audio: bytesToBase64(buf),
    });
    const text = extractTranscript(response).trim();
    if (!text) {
      return {
        text: null,
        kind,
        warning: "Whisper returned empty transcript",
      };
    }
    return { text, kind };
  } catch (error) {
    void error;
    throw badRequest("media transcription failed");
  }
}

export function isStreamingHost(url: string): boolean {
  return hostBlocked(url);
}

export function looksLikeDirectMedia(url: string, contentType?: string | null): boolean {
  if (kindFromMime(contentType ?? null)) return true;
  return kindFromUrl(url) != null;
}
