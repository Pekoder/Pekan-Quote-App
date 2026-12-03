"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Counts down to the next release using the server's clock: we measure the offset
 * between server and device time once, so a wrong device clock can't skew it.
 */
export function Countdown({ target, serverNow, className }: { target: string; serverNow: string; className?: string }) {
  const router = useRouter();
  const offset = useRef<number | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const refreshed = useRef(false);

  useEffect(() => {
    if (offset.current === null) offset.current = new Date(serverNow).getTime() - Date.now();
    const end = new Date(target).getTime();
    refreshed.current = false;
    const tick = () => {
      const left = end - (Date.now() + (offset.current ?? 0));
      setRemaining(Math.max(0, left));
      if (left <= 0 && !refreshed.current) {
        refreshed.current = true;
        // Give the publisher a few seconds, then load the new quiz.
        setTimeout(() => router.refresh(), 8000);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target, serverNow, router]);

  const text = remaining === null ? "--:--:--" : fmt(remaining);
  return (
    <span className={className} role="timer" aria-live="off" aria-label={remaining === null ? undefined : spoken(remaining)}>
      {text}
    </span>
  );
}

function fmt(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((n) => String(n).padStart(2, "0")).join(":");
}

function spoken(ms: number) {
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} hours ${m % 60} minutes` : `${m} minutes`;
}
