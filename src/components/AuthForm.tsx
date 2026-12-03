"use client";

import Link from "next/link";
import { useActionState, useSyncExternalStore } from "react";
import type { FormState } from "@/app/actions/auth";

const noop = () => () => {};

export function AuthForm({
  mode,
  action,
  next,
}: {
  mode: "signin" | "signup";
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  next: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const tz = useSyncExternalStore(
    noop,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    () => "UTC",
  );
  const signup = mode === "signup";

  return (
    <form action={formAction} className="card space-y-4" noValidate={false}>
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="timezone" value={tz} />
      {signup && (
        <div>
          <label htmlFor="displayName" className="label">Display name</label>
          <input id="displayName" name="displayName" required maxLength={40} autoComplete="nickname" className="field" />
        </div>
      )}
      <div>
        <label htmlFor="email" className="label">Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" className="field" />
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          required
          minLength={signup ? 8 : undefined}
          autoComplete={signup ? "new-password" : "current-password"}
          aria-describedby={signup ? "pw-hint" : undefined}
          className="field"
        />
        {signup && <p id="pw-hint" className="mt-1 text-sm text-muted">At least 8 characters.</p>}
      </div>
      {state.error && (
        <p role="alert" className="rounded-xl bg-bad-bg px-4 py-3 text-sm font-medium text-bad">{state.error}</p>
      )}
      <button type="submit" className="btn-primary w-full" disabled={pending}>
        {pending ? "Please wait…" : signup ? "Create account" : "Sign in"}
      </button>
      <p className="text-center text-sm text-muted">
        {signup ? "Already have an account? " : "New here? "}
        <Link href={`${signup ? "/signin" : "/signup"}?next=${encodeURIComponent(next)}`} className="font-semibold text-brand underline">
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
