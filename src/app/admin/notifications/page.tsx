import Link from "next/link";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { LocalTime } from "@/components/LocalTime";
import { query, queryOne } from "@/lib/db";

export const metadata = { title: "Delivery logs" };

export default async function DeliveryLogs() {
  const [perQuiz, recentErrors, subs, slots] = await Promise.all([
    query<{ quiz_id: string; title: string; published_at: Date; sent: number; pending: number; retry: number; failed: number; expired: number; first_sent: Date | null; last_sent: Date | null }>(
      `SELECT q.id AS quiz_id, q.title, q.published_at,
              count(*) FILTER (WHERE n.status = 'sent')::int AS sent,
              count(*) FILTER (WHERE n.status IN ('pending','sending'))::int AS pending,
              count(*) FILTER (WHERE n.status = 'retry')::int AS retry,
              count(*) FILTER (WHERE n.status = 'failed')::int AS failed,
              count(*) FILTER (WHERE n.status = 'expired')::int AS expired,
              min(n.sent_at) AS first_sent, max(n.sent_at) AS last_sent
         FROM notification_log n JOIN quizzes q ON q.id = n.quiz_id
        GROUP BY q.id ORDER BY q.published_at DESC LIMIT 30`,
    ),
    query<{ id: string; title: string; status: string; error_code: string | null; attempts: number; updated_at: Date }>(
      `SELECT n.id, q.title, n.status, n.error_code, n.attempts, n.updated_at
         FROM notification_log n JOIN quizzes q ON q.id = n.quiz_id
        WHERE n.status IN ('failed','retry','expired') ORDER BY n.updated_at DESC LIMIT 50`,
    ),
    queryOne<{ active: number; inactive: number; users: number; guests: number }>(
      `SELECT count(*) FILTER (WHERE active)::int AS active, count(*) FILTER (WHERE NOT active)::int AS inactive,
              count(*) FILTER (WHERE active AND user_id IS NOT NULL)::int AS users,
              count(*) FILTER (WHERE active AND user_id IS NULL)::int AS guests
         FROM push_subscriptions`,
    ),
    query<{ scheduled_at: Date; status: string; title: string | null; retry_count: number; last_error: string | null; published_at: Date | null }>(
      `SELECT s.scheduled_at, s.status, q.title, s.retry_count, s.last_error, s.published_at
         FROM release_slots s LEFT JOIN quizzes q ON q.id = s.quiz_id
        WHERE s.scheduled_at <= now() ORDER BY s.scheduled_at DESC LIMIT 24`,
    ),
  ]);

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-extrabold">Delivery logs</h1>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Active subscriptions", subs!.active],
          ["…signed-in users", subs!.users],
          ["…guests", subs!.guests],
          ["Expired / removed", subs!.inactive],
        ].map(([l, v]) => (
          <div key={l} className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{l}</p>
            <p className="mt-1 text-2xl font-black">{v}</p>
          </div>
        ))}
      </section>

      <section>
        <h2 className="text-xl font-bold">Release history</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Slot</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Quiz</th><th className="px-4 py-3">Published</th><th className="px-4 py-3">Notes</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {slots.map((s) => {
                const lateSec = s.published_at ? Math.round((s.published_at.getTime() - s.scheduled_at.getTime()) / 1000) : null;
                return (
                  <tr key={s.scheduled_at.toISOString()}>
                    <td className="px-4 py-2.5 font-mono"><LocalTime iso={s.scheduled_at.toISOString()} /></td>
                    <td className="px-4 py-2.5"><StatusBadge status={s.status} /></td>
                    <td className="px-4 py-2.5">{s.title ?? "—"}</td>
                    <td className="px-4 py-2.5 text-muted">{lateSec === null ? "—" : lateSec < 60 ? "on time" : `${Math.round(lateSec / 60)} min after slot start`}</td>
                    <td className="px-4 py-2.5 text-muted">{s.status !== "published" && s.last_error ? `${s.last_error}${s.retry_count ? ` (${s.retry_count} retries)` : ""}` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-xl font-bold">Push deliveries by quiz</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Quiz</th><th className="px-4 py-3">Sent</th><th className="px-4 py-3">Queued</th><th className="px-4 py-3">Retrying</th>
                <th className="px-4 py-3">Failed</th><th className="px-4 py-3">Expired</th><th className="px-4 py-3">Delivery window</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {perQuiz.map((r) => (
                <tr key={r.quiz_id}>
                  <td className="px-4 py-2.5 font-semibold"><Link className="text-brand hover:underline" href={`/admin/quizzes/${r.quiz_id}`}>{r.title}</Link></td>
                  <td className="px-4 py-2.5">{r.sent}</td>
                  <td className="px-4 py-2.5">{r.pending}</td>
                  <td className="px-4 py-2.5">{r.retry}</td>
                  <td className="px-4 py-2.5">{r.failed}</td>
                  <td className="px-4 py-2.5">{r.expired}</td>
                  <td className="px-4 py-2.5 text-muted">
                    {r.first_sent && r.last_sent ? `${Math.round((r.last_sent.getTime() - r.published_at.getTime()) / 1000)}s after publish` : "—"}
                  </td>
                </tr>
              ))}
              {perQuiz.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-muted">No notifications sent yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-xl font-bold">Recent problems</h2>
        <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-white text-sm">
          {recentErrors.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <StatusBadge status={e.status} />
              <span className="font-semibold">{e.title}</span>
              <span className="font-mono text-muted">{e.error_code ?? "—"}</span>
              <span className="text-muted">attempt {e.attempts}</span>
              <span className="ml-auto text-muted"><LocalTime iso={e.updated_at.toISOString()} mode="relative" /></span>
            </li>
          ))}
          {recentErrors.length === 0 && <li className="px-4 py-6 text-center text-muted">No failed deliveries. 🎉</li>}
        </ul>
      </section>
    </div>
  );
}
