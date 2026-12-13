"use client";

import { useEffect, useState } from "react";

type CopyState = "idle" | "copied" | "failed";

/**
 * Copies the text content of `targetId`, so what is shown is exactly what is copied.
 * If the Clipboard API is missing or refuses, the button says so instead of failing silently.
 * `subject` names the thing being copied for assistive tech ("Copy request").
 */
export function CopyButton({ targetId, subject }: { targetId: string; subject: string }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 1600);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      const text = document.getElementById(targetId)?.textContent ?? "";
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  const visible = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy";
  const hidden =
    state === "copied" ? `${subject} copied to the clipboard` : ` ${subject}`;

  return (
    <button
      type="button"
      className="btn btn-ghost copy-btn"
      aria-live="polite"
      onClick={() => void copy()}
    >
      {visible}
      <span className="sr-only">{hidden}</span>
    </button>
  );
}
