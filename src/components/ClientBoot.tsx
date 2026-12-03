"use client";

import { useEffect } from "react";
import { track } from "@/lib/client/track";

/** Registers the service worker (PWA + push), remembers the timezone, logs return visits. */
export function ClientBoot() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) document.cookie = `wkq_tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;

    try {
      const last = Number(localStorage.getItem("wkq_last_visit") ?? 0);
      const now = Date.now();
      if (last && now - last > 6 * 3600_000) track("return_visit", { days_since_last_visit: Math.floor((now - last) / 86_400_000) });
      localStorage.setItem("wkq_last_visit", String(now));
    } catch {
      /* storage disabled */
    }
  }, []);
  return null;
}
