"use client";

import { useEffect, useState } from "react";
import { dismissPrompt, enablePush, getPushState, promptRecentlyDismissed, type PushState } from "@/lib/client/push-client";
import { track } from "@/lib/client/track";

/**
 * Soft-ask before the browser's permission prompt (PRD §10): explain the benefit first,
 * only trigger the real prompt on an explicit click, and never nag people who declined.
 */
export function NotificationPrompt({ vapidKey, placement, signedIn }: { vapidKey: string | null; placement: string; signedIn: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!vapidKey) return;
    getPushState().then((s) => {
      setState(s);
      const show = (s === "default" || s === "granted-unsubscribed" || s === "needs-install") && !promptRecentlyDismissed();
      setHidden(!show);
      if (show) track("notification_prompt_shown", { placement, user_state: signedIn ? "signed_in" : "guest" });
    });
  }, [vapidKey, placement, signedIn]);

  if (!vapidKey || hidden || !state) {
    return state === "subscribed" ? (
      <p className="flex items-center gap-2 text-sm text-muted">
        <span aria-hidden>🔔</span> Alerts are on — we&apos;ll tell you when the next quiz drops.
      </p>
    ) : null;
  }

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const s = await enablePush(vapidKey!);
      setState(s);
      if (s === "subscribed") setHidden(true);
      else if (s === "denied") setHidden(true);
      else dismissPrompt();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`np-${placement}`} className="rounded-2xl border border-brand/20 bg-gradient-to-br from-white to-blue-50 p-5">
      <div className="flex items-start gap-4">
        <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sun text-xl">🔔</span>
        <div className="flex-1">
          <h2 id={`np-${placement}`} className="text-lg font-bold">Never miss a quiz</h2>
          {state === "needs-install" ? (
            <p className="mt-1 text-muted">
              On iPhone and iPad, alerts work once you add this site to your Home Screen: tap <strong>Share</strong>, then{" "}
              <strong>Add to Home Screen</strong>, and open it from there.
            </p>
          ) : (
            <p className="mt-1 text-muted">
              Get one short alert when each new quiz is published — up to every two hours. Turn it off any time in settings.
            </p>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {state !== "needs-install" && (
              <button type="button" className="btn-primary" onClick={enable} disabled={busy}>
                {busy ? "Turning on…" : "Turn on quiz alerts"}
              </button>
            )}
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                dismissPrompt();
                setHidden(true);
              }}
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
