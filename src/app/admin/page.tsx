import Link from "next/link";
import { createQuiz, runSchedulerNow } from "@/app/actions/admin";
import { ActionButton } from "@/components/admin/ActionButton";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { LocalTime } from "@/components/LocalTime";
import { query, queryOne } from "@/lib/db";
import { slotStart, upcomingSlots } from "@/lib/schedule";
import { AUTO_POOL_TARGET, AUTO_SOURCING, SLOT_HOURS } from "@/lib/config";
import { ensureRuntimeSchema } from "@/lib/schema";
import { enrichmentEnabled } from "@/lib/sourcing/enrich";

const SOURCE_LABEL: Record<string, string> = { manual: "Written by admin", opentdb: "Open Trivia DB", bank: "Question bank", recycled: "Encore" };

const FILTERS = ["all", "draft", "in_review", "approved", "published", "retired"] as const;

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "all" } = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(status) ? status : "all";
  const current = slotStart();
  const slots = upcomingSlots(12);
  await ensureRuntimeSchema();

  const [stats, currentSlot, assigned, quizzes, pool] = await Promise.all([
    queryOne<{ users: number; subs: number; opted_users: number; started: number; completed: number }>(
      `SELECT (SELECT count(*)::int FROM users) AS users,
              (SELECT count(*)::int FROM push_subscriptions WHERE active) AS subs,
              (SELECT count(DISTINCT user_id)::int FROM push_subscriptions WHERE active AND user_id IS NOT NULL) AS opted_users,
              (SELECT count(*)::int FROM quiz_attempts WHERE started_at > now() - interval '7 days') AS started,
              (SELECT count(*)::int FROM quiz_attempts WHERE status = 'submitted' AND started_at > now() - interval '7 days') AS completed`,
    ),
    queryOne<{ status: string; title: string | null; retry_count: number; last_error: string | null }>(
      `SELECT s.status, q.title, s.retry_count, s.last_error FROM release_slots s LEFT JOIN quizzes q ON q.id = s.quiz_id WHERE s.scheduled_at = $1`,
      [current],
    ),
    query<{ scheduled_at: Date; quiz_id: string; title: string }>(
      `SELECT s.scheduled_at, s.quiz_id, q.title FROM release_slots s JOIN quizzes q ON q.id = s.quiz_id
        WHERE s.status = 'pending' AND s.scheduled_at > now()`,
    ),
    query<{ id: string; title: string; topic: string; status: string; source: string; updated_at: Date; published_at: Date | null; scheduled_at: Date | null; n: number }>(
      `SELECT q.id, q.title, q.topic, q.status, q.source, q.updated_at, q.published_at, q.scheduled_at,
              (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS n
         FROM quizzes q ${filter === "all" ? "" : "WHERE q.status = $1"}
        ORDER BY CASE q.status WHEN 'in_review' THEN 0 WHEN 'draft' THEN 1 WHEN 'approved' THEN 2 WHEN 'published' THEN 3 ELSE 4 END,
                 coalesce(q.published_at, q.updated_at) DESC
        LIMIT 200`,
      filter === "all" ? [] : [filter],
    ),
    queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM quizzes q WHERE status = 'approved'`,
    ),
  ]);

  const byTime = new Map(assigned.map((a) => [a.scheduled_at.getTime(), a]));
  const completion = stats!.started ? Math.round((stats!.completed / stats!.started) * 100) : null;
  const optIn = stats!.users ? Math.round((stats!.opted_users / stats!.users) * 100) : null;
  const hoursCovered = pool!.n * SLOT_HOURS;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">Admin</h1>
        <div className="flex flex-wrap items-start gap-2">
          <ActionButton action={runSchedulerNow} label="Run scheduler now" />
          <form action={createQuiz}>
            <button className="btn-primary">+ New quiz</button>
          </form>
        </div>
      </div>

      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Registered users", stats!.users],
          ["Active push subscriptions", stats!.subs],
          ["Notification opt-in", optIn === null ? "—" : `${optIn}%`],
          ["Attempts (7 days)", stats!.started],
          ["Completion rate (7 days)", completion === null ? "—" : `${completion}%`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
            <p className="mt-1 text-2xl font-black">{value}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <div className="card">
          <h2 className="text-lg font-bold">Current slot</h2>
          <p className="mt-1 text-sm text-muted">
            Started <LocalTime iso={current.toISOString()} /> · a new slot every {SLOT_HOURS} hours (UTC)
          </p>
          <div className="mt-3 flex items-center gap-2">
            <StatusBadge status={currentSlot?.status ?? "pending"} />
            <span className="font-semibold">{currentSlot?.title ?? "No quiz yet"}</span>
          </div>
          {currentSlot?.last_error && currentSlot.status !== "published" && (
            <p className="mt-2 rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">
              {currentSlot.last_error} (retried {currentSlot.retry_count}×)
            </p>
          )}
          <p className={`mt-4 rounded-lg px-3 py-2 text-sm ${pool!.n === 0 ? "bg-bad-bg text-bad" : "bg-canvas text-muted"}`}>
            <strong>{pool!.n}</strong> approved quiz{pool!.n === 1 ? "" : "zes"} ready — covers about {hoursCovered} hours of releases.
          </p>
          <div className="mt-3 rounded-lg border border-line px-3 py-2 text-sm">
            <p className="font-semibold">
              Auto-supply: {AUTO_SOURCING ? <span className="text-good">on</span> : <span className="text-bad">off</span>}
            </p>
            <p className="mt-0.5 text-muted">
              {AUTO_SOURCING
                ? `Keeps ${AUTO_POOL_TARGET} quizzes in reserve from Open Trivia DB, then the built-in bank, then encores of older quizzes. Quizzes you write and approve always go out first.`
                : "Set AUTO_SOURCING=true to have the app write quizzes itself. Until then, approve quizzes here so no slot goes empty."}
              {AUTO_SOURCING && (enrichmentEnabled() ? " Explanations and titles are written by Claude." : " Add ANTHROPIC_API_KEY to have Claude write explanations and titles and screen out doubtful questions.")}
            </p>
          </div>
        </div>

        <div className="card">
          <h2 className="text-lg font-bold">Upcoming releases</h2>
          <p className="mt-1 text-sm text-muted">Unassigned slots auto-release from the pool (admin-written quizzes first). Times shown in your timezone.</p>
          <ol className="mt-3 divide-y divide-line text-sm">
            {slots.map((s) => {
              const a = byTime.get(s.getTime());
              return (
                <li key={s.toISOString()} className="flex items-center justify-between gap-3 py-2">
                  <LocalTime iso={s.toISOString()} className="font-mono text-muted" />
                  {a ? (
                    <Link href={`/admin/quizzes/${a.quiz_id}`} className="font-semibold text-brand hover:underline">{a.title}</Link>
                  ) : (
                    <span className="text-muted">Auto from pool</span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section aria-labelledby="quizzes-h">
        <h2 id="quizzes-h" className="text-xl font-bold">Quizzes</h2>
        <nav aria-label="Filter by status" className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={f === "all" ? "/admin" : `/admin?status=${f}`}
              aria-current={f === filter ? "page" : undefined}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold capitalize ${f === filter ? "bg-navy text-white" : "bg-white text-ink shadow-sm"}`}
            >
              {f.replace("_", " ")}
            </Link>
          ))}
        </nav>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-canvas text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Questions</th>
                <th className="px-4 py-3">Topic</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Release</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {quizzes.map((q) => (
                <tr key={q.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold">
                    <Link href={`/admin/quizzes/${q.id}`} className="text-brand hover:underline">{q.title}</Link>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={q.status} /></td>
                  <td className="px-4 py-3">{q.n}</td>
                  <td className="px-4 py-3 capitalize">{q.topic}</td>
                  <td className="px-4 py-3 text-muted">{SOURCE_LABEL[q.source] ?? q.source}</td>
                  <td className="px-4 py-3 text-muted">
                    {q.published_at ? (
                      <LocalTime iso={q.published_at.toISOString()} />
                    ) : q.scheduled_at ? (
                      <>Scheduled <LocalTime iso={q.scheduled_at.toISOString()} /></>
                    ) : q.status === "approved" ? (
                      "In pool"
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
              {quizzes.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">No quizzes here.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
