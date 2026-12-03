import Link from "next/link";
import { Countdown } from "@/components/Countdown";
import { LocalTime } from "@/components/LocalTime";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { officialAttemptFor } from "@/lib/attempts";
import { getCurrentUser, getGuestId } from "@/lib/auth";
import { getCurrentQuiz, listPublished } from "@/lib/quizzes";
import { vapidPublicKey } from "@/lib/push";
import { nextSlot } from "@/lib/schedule";
import { TOPIC_META, topicMeta } from "@/lib/topics";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const [{ deleted }, user, quiz, recent] = await Promise.all([searchParams, getCurrentUser(), getCurrentQuiz(), listPublished(4)]);
  const player = { userId: user?.id ?? null, guestId: user ? null : await getGuestId() };
  const done = quiz ? await officialAttemptFor(player, quiz.id) : null;
  const next = nextSlot();
  const now = new Date();
  const earlier = recent.filter((q) => q.id !== quiz?.id).slice(0, 3);

  return (
    <>
      {deleted && (
        <p role="status" className="bg-good-bg px-4 py-3 text-center text-sm font-medium text-good">
          Your account and its data have been deleted.
        </p>
      )}

      <section className="on-dark relative overflow-hidden bg-navy text-white">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand/40 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-16 h-72 w-72 rounded-full bg-teal/30 blur-3xl" />
        <div className="relative mx-auto grid max-w-5xl gap-8 px-4 pb-14 pt-10 sm:pt-14 md:grid-cols-[1.2fr_1fr] md:items-center">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-sun">A new challenge every two hours</p>
            <h1 className="mt-3 text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl">How well do you know the world?</h1>
            <p className="mt-4 max-w-md text-lg text-slate-300">Learn something new, one question at a time. Five quick questions, instant answers and explanations.</p>
          </div>

          <div className="rounded-3xl bg-white p-6 text-ink shadow-2xl shadow-black/30">
            {quiz ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-good-bg px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-good">
                    <span className="h-2 w-2 rounded-full bg-good" aria-hidden /> Live now
                  </span>
                  <span className="text-sm text-muted">
                    Released <LocalTime iso={quiz.published_at!.toISOString()} mode="time" />
                  </span>
                </div>
                <h2 className="mt-3 text-2xl font-extrabold">{quiz.title}</h2>
                <p className="mt-1 text-muted">{quiz.description}</p>
                <p className="mt-3 flex flex-wrap gap-2 text-sm">
                  <span className="chip">{topicMeta(quiz.topic).emoji} {topicMeta(quiz.topic).label}</span>
                  <span className="chip">{quiz.question_count} questions</span>
                  <span className="chip">~2 min</span>
                </p>
                {done ? (
                  <div className="mt-5 space-y-3">
                    <p className="rounded-xl bg-canvas px-4 py-3 font-semibold">
                      You scored {done.score}/{done.total} on this one.{done.score / done.total >= 0.6 ? " 🎉" : ""}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <Link href={`/results/${done.id}`} className="btn-ghost">See answers</Link>
                      <Link href={`/quiz/${quiz.id}?src=home`} className="btn-primary">Practice again</Link>
                    </div>
                  </div>
                ) : (
                  <Link href={`/quiz/${quiz.id}?src=home`} className="btn-sun mt-5 w-full text-lg">
                    Start quiz →
                  </Link>
                )}
              </>
            ) : (
              <>
                <h2 className="text-2xl font-extrabold">The first quiz is on its way</h2>
                <p className="mt-2 text-muted">Check back when the countdown ends.</p>
              </>
            )}
            <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
              <span className="text-sm font-semibold uppercase tracking-wide text-muted">Next quiz in</span>
              <Countdown target={next.toISOString()} serverNow={now.toISOString()} className="font-mono text-2xl font-bold tabular-nums text-brand" />
            </div>
            <p className="mt-1 text-right text-xs text-muted">
              at <LocalTime iso={next.toISOString()} mode="time" />, your time
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-10 px-4 py-10">
        <NotificationPrompt vapidKey={vapidPublicKey()} placement="home" signedIn={!!user} />

        <section aria-labelledby="topics-h">
          <h2 id="topics-h" className="text-xl font-bold">Topics we cover</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Object.entries(TOPIC_META).map(([key, t]) => (
              <li key={key} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-3 text-sm font-semibold">
                <span aria-hidden className="text-xl">{t.emoji}</span> {t.label}
              </li>
            ))}
          </ul>
        </section>

        {earlier.length > 0 && (
          <section aria-labelledby="recent-h">
            <div className="flex items-end justify-between">
              <h2 id="recent-h" className="text-xl font-bold">Missed one? Play earlier quizzes</h2>
              <Link href="/quizzes" className="text-sm font-semibold text-brand hover:underline">Full archive</Link>
            </div>
            <ul className="mt-4 grid gap-3 sm:grid-cols-3">
              {earlier.map((q) => (
                <li key={q.id}>
                  <Link href={`/quiz/${q.id}?src=archive`} className="card block h-full transition hover:border-brand/40 hover:shadow-md">
                    <span className="chip">{topicMeta(q.topic).emoji} {topicMeta(q.topic).label}</span>
                    <h3 className="mt-2 font-bold">{q.title}</h3>
                    <p className="mt-1 text-sm text-muted"><LocalTime iso={q.published_at!.toISOString()} /></p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!user && (
          <section className="card flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-bold">Keep your streak across devices</h2>
              <p className="text-muted">You can play as a guest. Create a free account to save your history and streaks everywhere.</p>
            </div>
            <Link href="/signup" className="btn-primary shrink-0">Create account</Link>
          </section>
        )}
      </div>
    </>
  );
}
