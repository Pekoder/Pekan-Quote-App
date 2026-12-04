import Link from "next/link";
import { LocalTime } from "@/components/LocalTime";
import { getCurrentUser, getPlayer } from "@/lib/auth";
import { listMissedQuizzes, listWrongAnswers, type WrongAnswer } from "@/lib/catchup";
import { intervalLabel } from "@/lib/config";
import { topicMeta } from "@/lib/topics";

export const dynamic = "force-dynamic";
export const metadata = { title: "Catch up" };

export default async function CatchUpPage() {
  const [user, player] = await Promise.all([getCurrentUser(), getPlayer()]);
  const [missed, wrong] = await Promise.all([listMissedQuizzes(player), listWrongAnswers(player)]);
  const started = !!(player.userId || player.guestId);

  // Group wrong answers by quiz so each "Try again" covers all of that quiz's misses.
  const byQuiz = new Map<string, { title: string; topic: string; items: WrongAnswer[] }>();
  for (const w of wrong) {
    const g = byQuiz.get(w.quizId) ?? { title: w.quizTitle, topic: w.topic, items: [] };
    g.items.push(w);
    byQuiz.set(w.quizId, g);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-8">
      <header>
        <h1 className="text-3xl font-extrabold">Catch up</h1>
        <p className="mt-2 text-muted">
          A new quiz goes live {intervalLabel()}. Anything you missed is saved here, so you can answer every question in
          your own time. Your first go at a missed quiz still counts towards your stats and streak.
        </p>
      </header>

      {!user && started && (
        <p className="rounded-xl bg-sky-soft px-4 py-3 text-sm text-navy">
          You&apos;re playing as a guest, so this list lives on this device.{" "}
          <Link href="/signup?next=/catch-up" className="font-semibold underline">Create an account</Link> to keep it everywhere.
        </p>
      )}

      <section aria-labelledby="missed-h">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="missed-h" className="text-xl font-bold">Quizzes you missed</h2>
          {missed.length > 0 && <span className="chip bg-coral/15 text-coral-text">{missed.length} to play</span>}
        </div>
        {!started ? (
          <div className="card mt-4 text-center">
            <p className="text-muted">Play your first quiz and we&apos;ll keep track of any you miss from then on.</p>
            <Link href="/" className="btn-primary mt-4">Play the current quiz</Link>
          </div>
        ) : missed.length === 0 ? (
          <div className="card mt-4 text-center">
            <p className="font-semibold">You&apos;re all caught up. 🎉</p>
            <p className="mt-1 text-sm text-muted">Every quiz released since you started has been answered.</p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {missed.map((q) => (
              <li key={q.id} className="flex items-center gap-4 px-4 py-3.5">
                <span aria-hidden className="text-2xl">{topicMeta(q.topic).emoji}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{q.title}</p>
                  <p className="text-sm text-muted">
                    Released <LocalTime iso={q.publishedAt.toISOString()} /> · {q.questionCount} questions
                  </p>
                </div>
                <Link href={`/quiz/${q.id}?src=catchup`} className="btn-coral min-h-10 shrink-0 px-4 text-sm">
                  Play
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="wrong-h">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="wrong-h" className="text-xl font-bold">Questions to try again</h2>
          {wrong.length > 0 && <span className="chip">{wrong.length} to review</span>}
        </div>
        <p className="mt-1 text-sm text-muted">Questions you got wrong drop off this list once you answer them correctly in a replay.</p>
        {wrong.length === 0 ? (
          <div className="card mt-4 text-center text-muted">Nothing to review right now.</div>
        ) : (
          <div className="mt-4 space-y-3">
            {[...byQuiz].map(([quizId, g]) => (
              <div key={quizId} className="card">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate font-semibold">
                    <span aria-hidden>{topicMeta(g.topic).emoji}</span> {g.title}
                  </p>
                  <Link href={`/quiz/${quizId}?src=review`} className="btn-ghost min-h-10 shrink-0 px-4 text-sm">
                    Try again
                  </Link>
                </div>
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink/90">
                  {g.items.map((w) => (
                    <li key={w.questionId}>{w.prompt}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
