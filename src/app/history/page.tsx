import { cookies } from "next/headers";
import Link from "next/link";
import { LocalTime } from "@/components/LocalTime";
import { listHistory, officialCompletions } from "@/lib/attempts";
import { getCurrentUser, getPlayer } from "@/lib/auth";
import { computeStreak, STREAK_RULE } from "@/lib/streaks";
import { topicMeta } from "@/lib/topics";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your history" };

export default async function HistoryPage() {
  const [user, player] = await Promise.all([getCurrentUser(), getPlayer()]);
  const tz = user?.timezone ?? decodeURIComponent((await cookies()).get("wkq_tz")?.value ?? "UTC");
  const [history, completions] = await Promise.all([listHistory(player), officialCompletions(player)]);
  const streak = computeStreak(completions, tz);
  const official = history.filter((h) => h.isOfficial);
  const avg = official.length ? Math.round((official.reduce((s, h) => s + h.score / h.total, 0) / official.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-3xl font-extrabold">Your history</h1>
      {!user && (
        <p className="rounded-xl bg-sky-soft px-4 py-3 text-sm text-navy">
          You&apos;re playing as a guest — this history lives on this device only.{" "}
          <Link href="/signup?next=/history" className="font-semibold underline">Create an account</Link> to keep it everywhere.
        </p>
      )}

      <section aria-label="Streak summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Current streak", value: `${streak.current} ${streak.current === 1 ? "day" : "days"}`, accent: true },
          { label: "Longest streak", value: `${streak.longest} ${streak.longest === 1 ? "day" : "days"}` },
          { label: "Quizzes completed", value: official.length },
          { label: "Average score", value: official.length ? `${avg}%` : "—" },
        ].map((s) => (
          <div key={s.label} className={`rounded-2xl p-4 ${s.accent ? "bg-navy text-white" : "border border-line bg-white"}`}>
            <p className={`text-sm font-semibold ${s.accent ? "text-coral" : "text-muted"}`}>{s.label}</p>
            <p className="mt-1 font-display text-2xl font-extrabold">{s.value}</p>
          </div>
        ))}
      </section>
      <p className="text-sm text-muted">
        {streak.current > 0 && !streak.playedToday && <strong className="text-ink">Play today to keep your streak going! </strong>}
        <span className="font-semibold">How streaks work:</span> {STREAK_RULE}
      </p>

      <section aria-labelledby="past-h">
        <h2 id="past-h" className="text-xl font-bold">Past quizzes</h2>
        {history.length === 0 ? (
          <div className="card mt-4 text-center">
            <p className="text-muted">No quizzes completed yet.</p>
            <Link href="/" className="btn-primary mt-4">Play the current quiz</Link>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {history.map((h) => (
              <li key={h.attemptId}>
                <Link href={`/results/${h.attemptId}`} className="flex items-center gap-4 px-4 py-3.5 hover:bg-slate-50">
                  <span aria-hidden className="text-2xl">{topicMeta(h.topic).emoji}</span>
                  <span className="flex-1">
                    <span className="block font-semibold">{h.title}</span>
                    <span className="text-sm text-muted">
                      <LocalTime iso={h.submittedAt.toISOString()} /> · {h.isOfficial ? "Completed" : "Practice"}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-lg font-black">{h.score}/{h.total}</span>
                    <span className="text-xs text-muted">{Math.round((h.score / h.total) * 100)}%</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
