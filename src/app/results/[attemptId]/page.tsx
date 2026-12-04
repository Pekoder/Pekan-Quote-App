import Link from "next/link";
import { notFound } from "next/navigation";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { ShareButton } from "@/components/ShareButton";
import { Countdown } from "@/components/Countdown";
import { getAttemptResult } from "@/lib/attempts";
import { getCurrentUser, getPlayer } from "@/lib/auth";
import { listMissedQuizzes } from "@/lib/catchup";
import { siteUrl } from "@/lib/config";
import { vapidPublicKey } from "@/lib/push";
import { nextSlot } from "@/lib/schedule";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your results" };

const LETTERS = "ABCDEF";

function verdict(pct: number) {
  if (pct === 100) return "Perfect score! 🌟";
  if (pct >= 80) return "Excellent work! 🎉";
  if (pct >= 60) return "Nicely done! 👏";
  if (pct >= 40) return "Good effort — you learned something new.";
  return "Every expert started somewhere. 🌱";
}

export default async function ResultsPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  const player = await getPlayer();
  const [result, user, missed] = await Promise.all([getAttemptResult(attemptId, player), getCurrentUser(), listMissedQuizzes(player)]);
  if (!result) notFound();
  const nextMissed = missed.find((m) => m.id !== result.quizId);
  const pct = Math.round((result.score / result.total) * 100);
  const next = nextSlot();
  const shareText = `I scored ${result.score}/${result.total} on "${result.quizTitle}" in World Knowledge Quiz 🌍 Can you beat me?`;

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 sm:py-10">
      <section className="card text-center" aria-labelledby="score-h">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-coral-text">{result.quizTitle}</p>
        <h1 id="score-h" className="sr-only">Your results</h1>
        <div
          className="mx-auto mt-4 grid h-36 w-36 place-items-center rounded-full"
          style={{ background: `conic-gradient(var(--color-coral) ${pct * 3.6}deg, var(--color-sky-soft) 0deg)` }}
        >
          <div className="grid h-28 w-28 place-items-center rounded-full bg-white">
            <p>
              <span className="block font-display text-4xl font-extrabold">
                {result.score}/{result.total}
              </span>
              <span className="text-sm font-semibold text-muted">{pct}%</span>
            </p>
          </div>
        </div>
        <p className="mt-4 font-display text-xl font-bold">{verdict(pct)}</p>
        <p className="mt-1 text-muted">
          {result.score} correct · {result.total - result.score} incorrect
          {!result.isOfficial && " · practice attempt (doesn't affect your streak)"}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Link href="/" className="btn-ghost">Home</Link>
          <Link href={`/quiz/${result.quizId}?src=results`} className="btn-ghost">Practice again</Link>
          <ShareButton className="col-span-2 sm:col-span-1" text={shareText} url={`${siteUrl()}/quiz/${result.quizId}?src=share`} />
        </div>
      </section>

      {nextMissed && (
        <section className="on-dark flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy p-4 text-white sm:p-5">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-coral">Catch up · {missed.length} left</p>
            <p className="mt-1 truncate font-display text-lg font-bold">{nextMissed.title}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Link href="/catch-up" className="btn min-h-11 border border-white/20 px-4 text-sm text-white hover:bg-white/10">All</Link>
            <Link href={`/quiz/${nextMissed.id}?src=catchup`} className="btn-coral min-h-11 px-4 text-sm">Play next →</Link>
          </div>
        </section>
      )}

      <NotificationPrompt vapidKey={vapidPublicKey()} placement="results" signedIn={!!user} />

      <section aria-labelledby="answers-h">
        <h2 id="answers-h" className="text-xl font-bold">Answers &amp; explanations</h2>
        <ol className="mt-4 space-y-4">
          {result.questions.map((q, i) => (
            <li key={q.id} className="card">
              <div className="flex items-start gap-3">
                <span
                  className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${q.isCorrect ? "bg-good-bg text-good" : "bg-bad-bg text-bad"}`}
                  aria-label={q.isCorrect ? "Correct" : "Incorrect"}
                >
                  {q.isCorrect ? "✓" : "✗"}
                </span>
                <h3 className="font-bold leading-snug">
                  <span className="sr-only">Question {i + 1}: </span>
                  {q.prompt}
                </h3>
              </div>
              <ul className="mt-3 space-y-2">
                {q.options.map((o, oi) => {
                  const correct = o.id === q.correctOptionId;
                  const chosen = o.id === q.selectedOptionId;
                  return (
                    <li
                      key={o.id}
                      className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm ${
                        correct ? "border-good/40 bg-good-bg font-semibold" : chosen ? "border-bad/40 bg-bad-bg" : "border-line"
                      }`}
                    >
                      <span aria-hidden className="w-4 font-bold text-muted">{LETTERS[oi]}</span>
                      <span className="flex-1">{o.label}</span>
                      {correct && <span className="text-xs font-bold text-good">Correct answer</span>}
                      {chosen && !correct && <span className="text-xs font-bold text-bad">Your answer</span>}
                      {chosen && correct && <span className="sr-only">(your answer)</span>}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 rounded-lg bg-sky-soft px-3 py-2.5 text-sm leading-relaxed text-ink">
                <strong>Why: </strong>
                {q.explanation}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section className="card flex flex-col items-center gap-2 text-center">
        <p className="font-semibold text-muted">Next quiz in</p>
        <Countdown target={next.toISOString()} serverNow={new Date().toISOString()} className="font-display text-3xl font-bold tabular-nums text-coral-text" />
        {!user && (
          <p className="mt-2 text-sm text-muted">
            <Link href="/signup" className="font-semibold text-brand underline">Create an account</Link> to keep your history and streak across devices.
          </p>
        )}
      </section>
    </div>
  );
}
