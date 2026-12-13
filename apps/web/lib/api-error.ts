/** Normalize API / BFF error payloads for UI status lines. */
export function formatApiError(data: unknown, fallback = "request failed"): string {
  if (!data || typeof data !== "object") return fallback;
  const obj = data as {
    error?: unknown;
    message?: unknown;
  };
  const err = obj.error;
  if (typeof err === "string" && err.trim()) return err;
  if (err && typeof err === "object") {
    const nested = err as { message?: unknown; code?: unknown };
    if (typeof nested.message === "string" && nested.message.trim()) {
      return nested.message;
    }
  }
  if (typeof obj.message === "string" && obj.message.trim()) return obj.message;
  return fallback;
}
