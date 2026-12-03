"use client";

import { useState } from "react";

/** Shares a score summary only — no names, emails or account details. */
export function ShareButton({ text, url, className = "" }: { text: string; url: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "World Knowledge Quiz", text, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <button type="button" className={`btn-primary ${className}`} onClick={share}>
      <span aria-live="polite">{copied ? "Copied!" : "Share result"}</span>
    </button>
  );
}
