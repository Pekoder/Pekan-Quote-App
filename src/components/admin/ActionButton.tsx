"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions/admin";

export function ActionButton({
  action,
  label,
  className = "btn-ghost",
  confirm,
}: {
  action: () => Promise<ActionResult | void>;
  label: string;
  className?: string;
  confirm?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => {
            const r = await action();
            setResult(r ?? null);
            router.refresh();
          });
        }}
      >
        {pending ? "Working…" : label}
      </button>
      {result?.error && <span role="alert" className="max-w-xs text-sm text-bad">{result.error}</span>}
      {result?.ok && <span role="status" className="max-w-xs text-sm text-good">{result.ok}</span>}
    </span>
  );
}
