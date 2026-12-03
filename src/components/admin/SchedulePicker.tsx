"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import { scheduleQuiz } from "@/app/actions/admin";

const noop = () => () => {};

export function SchedulePicker({ quizId, current, slots }: { quizId: string; current: string | null; slots: string[] }) {
  const router = useRouter();
  const [value, setValue] = useState(current ?? "");
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const options = current && !slots.includes(current) ? [current, ...slots] : slots;
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(undefined, { timeZone: isClient ? undefined : "UTC", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) +
    ` (${iso.slice(11, 16)} UTC)`;

  return (
    <div className="mt-4 flex flex-wrap items-end gap-2">
      <div>
        <label htmlFor="slot" className="label">Release slot</label>
        <select id="slot" className="field min-w-72" value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Auto — next free slot from the pool</option>
          {options.map((s) => (
            <option key={s} value={s}>
              {fmt(s)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="btn-primary"
        disabled={pending || value === (current ?? "")}
        onClick={() =>
          start(async () => {
            setMsg(await scheduleQuiz(quizId, value || null));
            router.refresh();
          })
        }
      >
        {pending ? "Saving…" : "Save schedule"}
      </button>
      {msg?.error && <p role="alert" className="w-full text-sm text-bad">{msg.error}</p>}
      {msg?.ok && <p role="status" className="w-full text-sm text-good">{msg.ok}</p>}
    </div>
  );
}
