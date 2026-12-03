"use client";

import { useEffect, useState, useTransition } from "react";
import { setQuizAlerts } from "@/app/actions/auth";
import { disablePush, enablePush, getPushState, getRegistration, type PushState } from "@/lib/client/push-client";

const LABELS: Record<PushState, string> = {
  subscribed: "On for this device",
  "granted-unsubscribed": "Off for this device",
  default: "Off — not yet enabled",
  denied: "Blocked in your browser settings",
  unsupported: "Not supported in this browser",
  "needs-install": "Add to Home Screen to enable (iPhone/iPad)",
};

export function PushSettings({ vapidKey, accountAlerts }: { vapidKey: string | null; accountAlerts: boolean | null }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [alerts, setAlerts] = useState(accountAlerts);
  const [, startTransition] = useTransition();

  useEffect(() => {
    getPushState().then(setState);
  }, []);

  async function toggle() {
    if (!vapidKey) return;
    setBusy(true);
    setMsg(null);
    try {
      setState(state === "subscribed" ? await disablePush() : await enablePush(vapidKey));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setMsg(null);
    const sub = await (await getRegistration())?.pushManager.getSubscription();
    if (!sub) return;
    const res = await fetch("/api/push/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    setMsg(res.ok ? "Test notification sent — it should arrive in a moment." : ((await res.json()).error ?? "Couldn't send a test."));
  }

  const canToggle = vapidKey && state && ["subscribed", "granted-unsubscribed", "default"].includes(state);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">New-quiz alerts on this device</p>
          <p className="text-sm text-muted" aria-live="polite">
            {!vapidKey ? "Push isn't configured on this server yet." : state ? LABELS[state] : "Checking…"}
          </p>
        </div>
        {canToggle && (
          <button type="button" onClick={toggle} disabled={busy} className={state === "subscribed" ? "btn-ghost" : "btn-primary"}>
            {busy ? "…" : state === "subscribed" ? "Turn off" : "Turn on"}
          </button>
        )}
      </div>
      {state === "denied" && (
        <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-muted">
          You&apos;ve blocked notifications for this site. To turn them on, open your browser&apos;s site settings (usually the icon next to the
          address bar), allow notifications, then reload this page. The quiz works normally either way.
        </p>
      )}
      {state === "subscribed" && (
        <button type="button" onClick={sendTest} className="text-sm font-semibold text-brand underline">
          Send me a test notification
        </button>
      )}
      {alerts !== null && (
        <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-line pt-4">
          <span>
            <span className="block font-semibold">Quiz alerts on all my devices</span>
            <span className="text-sm text-muted">Pause every alert for your account without unsubscribing each device.</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={alerts}
            onChange={(e) => {
              const v = e.target.checked;
              setAlerts(v);
              startTransition(() => setQuizAlerts(v));
            }}
            className="h-6 w-11 cursor-pointer appearance-none rounded-full bg-slate-300 transition-colors before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-brand checked:before:translate-x-[22px]"
          />
        </label>
      )}
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
    </div>
  );
}
