import Link from "next/link";
import { Countdown } from "@/components/Countdown";
import { LocalTime } from "@/components/LocalTime";
import { NotificationPrompt } from "@/components/NotificationPrompt";
import { officialAttemptFor } from "@/lib/attempts";
import { listMissedQuizzes } from "@/lib/catchup";
import { intervalLabel } from "@/lib/config";
import { getCurrentUser, getGuestId } from "@/lib/auth";
import { getCurrentQuiz, listPublished } from "@/lib/quizzes";
import { vapidPublicKey } from "@/lib/push";
import { nextSlot } from "@/lib/schedule";
import { TOPIC_META, topicMeta } from "@/lib/topics";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const [{ deleted }, user, quiz, recent] = await Promise.all([searchParams, getCurrentUser(), getCurrentQuiz(), listPublished(4)]);
  const player = { userId: user?.id ?? null, guestId: user ? null : await getGuestId() };
  const [done, missed] = await Promise.all([quiz ? officialAttemptFor(player, quiz.id) : null, listMissedQuizzes(player)]);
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
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-coral/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-16 h-72 w-72 rounded-full bg-sky/25 blur-3xl" />
        <div className="relative mx-auto grid max-w-5xl gap-7 px-4 pb-10 pt-8 sm:gap-8 sm:pb-14 sm:pt-14 md:grid-cols-[1.2fr_1fr] md:items-center">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-sky">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-coral" /> A new challenge {intervalLabel()}
            </p>
            <h1 className="mt-4 text-[2.5rem] font-extrabold leading-[1.02] tracking-tight sm:text-6xl">
              How well do you know the <span className="text-coral">world?</span>
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-sky sm:text-lg">Learn something new, one question at a time. Five quick questions, instant answers and explanations.</p>
          </div>

          <div className="rounded-3xl bg-white p-5 text-ink shadow-2xl shadow-black/40 sm:p-6">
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
                  <Link href={`/quiz/${quiz.id}?src=home`} className="btn-coral mt-5 min-h-14 w-full text-lg">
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
              <Countdown target={next.toISOString()} serverNow={now.toISOString()} className="font-display text-2xl font-bold tabular-nums text-coral-text" />
            </div>
            <p className="mt-1 text-right text-xs text-muted">
              at <LocalTime iso={next.toISOString()} mode="time" />, your time
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl space-y-9 px-4 py-8 sm:space-y-10 sm:py-10">
        {missed.length > 0 && (
          <Link
            href="/catch-up"
            className="flex items-center gap-4 rounded-2xl border border-coral/30 bg-white p-4 shadow-sm transition hover:border-coral sm:p-5"
          >
            <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-coral font-display text-xl font-extrabold text-navy">
              {missed.length > 99 ? "99+" : missed.length}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-lg font-bold">
                You missed {missed.length === 1 ? "a quiz" : `${missed.length} quizzes`}
              </span>
              <span className="block text-sm text-muted">They&apos;re saved for you. Catch up and they still count towards your stats.</span>
            </span>
            <span aria-hidden className="text-2xl text-coral">›</span>
          </Link>
        )}

        <NotificationPrompt vapidKey={vapidPublicKey()} placement="home" signedIn={!!user} />

        <section aria-labelledby="topics-h">
          <h2 id="topics-h" className="text-xl font-bold">Topics we cover</h2>
          <ul className="-mx-4 mt-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-5 sm:gap-3 sm:overflow-visible sm:px-0">
            {Object.entries(TOPIC_META).map(([key, t]) => (
              <li
                key={key}
                className="flex shrink-0 snap-start items-center gap-2 rounded-full border border-line bg-white px-4 py-2.5 text-sm font-semibold sm:rounded-xl sm:px-3 sm:py-3"
              >
                <span aria-hidden className="text-lg sm:text-xl">{t.emoji}</span> {t.label}
              </li>
            ))}
          </ul>
        </section>

        {earlier.length > 0 && (
          <section aria-labelledby="recent-h">
            <div className="flex items-end justify-between gap-4">
              <h2 id="recent-h" className="text-xl font-bold">Missed one?</h2>
              <Link href="/quizzes" className="shrink-0 whitespace-nowrap text-sm font-semibold text-coral-text hover:underline">See all →</Link>
            </div>
            <ul className="mt-4 grid gap-3 sm:grid-cols-3">
              {earlier.map((q) => (
                <li key={q.id}>
                  <Link
                    href={`/quiz/${q.id}?src=archive`}
                    className="card flex h-full items-center gap-4 !p-4 transition hover:border-sky hover:shadow-md sm:flex-col sm:items-start sm:!p-5"
                  >
                    <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sky-soft text-2xl">
                      {topicMeta(q.topic).emoji}
                    </span>
                    <span className="min-w-0 flex-1">
                      <h3 className="truncate font-bold">{q.title}</h3>
                      <span className="mt-0.5 block text-sm text-muted"><LocalTime iso={q.published_at!.toISOString()} /></span>
                    </span>
                    <span aria-hidden className="text-xl text-coral sm:hidden">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!user && (
          <section className="on-dark flex flex-col items-start justify-between gap-4 rounded-3xl bg-navy p-6 text-white sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-bold">Keep your streak across devices</h2>
              <p className="mt-1 text-sky">You can play as a guest. Create a free account to save your history and streaks everywhere.</p>
            </div>
            <Link href="/signup" className="btn-coral w-full shrink-0 sm:w-auto">Create account</Link>
          </section>
        )}
      </div>
    </>
  );
}
