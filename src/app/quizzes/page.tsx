import Link from "next/link";
import { LocalTime } from "@/components/LocalTime";
import { query } from "@/lib/db";
import { getPlayer } from "@/lib/auth";
import { listPublished } from "@/lib/quizzes";
import { topicMeta } from "@/lib/topics";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quiz archive" };

export default async function ArchivePage() {
  const [quizzes, player] = await Promise.all([listPublished(100), getPlayer()]);
  const played = player.userId || player.guestId
    ? await query<{ quiz_id: string; score: number; total: number }>(
        `SELECT quiz_id, score, total FROM quiz_attempts
          WHERE is_official AND status = 'submitted' AND ${player.userId ? "user_id = $1" : "user_id IS NULL AND guest_id = $1"}`,
        [player.userId ?? player.guestId],
      )
    : [];
  const scores = new Map(played.map((p) => [p.quiz_id, p]));

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-extrabold">Quiz archive</h1>
      <p className="mt-1 text-muted">Every published quiz stays playable. The newest one is the current quiz.</p>
      <ul className="mt-6 space-y-3">
        {quizzes.map((q, i) => {
          const s = scores.get(q.id);
          return (
            <li key={q.id}>
              <Link href={`/quiz/${q.id}?src=archive`} className="card flex items-center gap-4 transition hover:border-brand/40 hover:shadow-md">
                <span aria-hidden className="text-3xl">{topicMeta(q.topic).emoji}</span>
                <span className="flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{q.title}</span>
                    {i === 0 && <span className="rounded-full bg-good-bg px-2 py-0.5 text-xs font-bold text-good">Current</span>}
                  </span>
                  <span className="text-sm text-muted">
                    <LocalTime iso={q.published_at!.toISOString()} /> · {q.question_count} questions
                  </span>
                </span>
                <span className="text-right text-sm font-semibold">
                  {s ? <span className="text-ink">{s.score}/{s.total}</span> : <span className="text-brand">Play →</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
