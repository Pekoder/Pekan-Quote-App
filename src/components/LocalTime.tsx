"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** Formats a UTC timestamp in the visitor's own timezone (server renders a neutral UTC fallback). */
export function LocalTime({ iso, mode = "datetime", className }: { iso: string; mode?: "datetime" | "time" | "date" | "relative"; className?: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => format(iso, mode),
    () => format(iso, mode, "UTC"),
  );
  return (
    <time dateTime={iso} className={className}>
      {text}
    </time>
  );
}

function format(iso: string, mode: string, timeZone?: string): string {
  const d = new Date(iso);
  if (mode === "relative") {
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  }
  const opts: Intl.DateTimeFormatOptions =
    mode === "time"
      ? { hour: "numeric", minute: "2-digit" }
      : mode === "date"
        ? { weekday: "short", day: "numeric", month: "short" }
        : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" };
  const s = new Intl.DateTimeFormat(undefined, { ...opts, timeZone }).format(d);
  return timeZone === "UTC" ? `${s} UTC` : s;
}
