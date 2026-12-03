"use client";

import { useActionState } from "react";
import { deleteAccount, updateProfile } from "@/app/actions/auth";

export function ProfileForm({ displayName, email, timezone, zones }: { displayName: string; email: string; timezone: string; zones: string[] }) {
  const [state, action, pending] = useActionState(updateProfile, {});
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="displayName" className="label">Display name</label>
        <input id="displayName" name="displayName" defaultValue={displayName} required maxLength={40} className="field" />
      </div>
      <div>
        <p className="label">Email</p>
        <p className="text-muted">{email}</p>
      </div>
      <div>
        <label htmlFor="timezone" className="label">Timezone (used for streaks)</label>
        <select id="timezone" name="timezone" defaultValue={timezone} className="field">
          {(zones.includes(timezone) ? zones : [timezone, ...zones]).map((z) => (
            <option key={z} value={z}>{z.replaceAll("_", " ")}</option>
          ))}
        </select>
      </div>
      {state.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-good">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save profile"}</button>
    </form>
  );
}

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState(deleteAccount, {});
  return (
    <form action={action} className="space-y-3">
      <p className="text-sm text-muted">
        Permanently deletes your account, quiz history and notification subscriptions. This can&apos;t be undone.
      </p>
      <label htmlFor="confirm" className="label">Type &quot;delete&quot; to confirm</label>
      <input id="confirm" name="confirm" autoComplete="off" className="field max-w-xs" />
      {state.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      <button className="btn-danger" disabled={pending}>{pending ? "Deleting…" : "Delete my account"}</button>
    </form>
  );
}
