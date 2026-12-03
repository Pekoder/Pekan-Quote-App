"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicQuiz } from "@/lib/quizzes";
import { track } from "@/lib/client/track";

interface Saved {
  attemptId: string;
  answers: Record<string, string>;
  index: number;
  startedAt: number;
}

const now = () => Date.now();
const storageKey = (quizId: string) => `wkq_attempt_${quizId}`;
const LETTERS = "ABCDEF";

export function QuizPlayer({ quiz, source, practice, signedIn }: { quiz: PublicQuiz; source: string; practice: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const startedAt = useRef(0);
  const questionShownAt = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const total = quiz.questions.length;
  const q = quiz.questions[index];
  const isLast = index === total - 1;
  const answeredCount = Object.keys(answers).length;

  // Create (or resume) the attempt. State is only set in promise callbacks.
  const start = useCallback(() => {
    fetch(`/api/quizzes/${quiz.id}/attempts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not start the quiz.");
        return data as { attemptId: string };
      })
      .then((data) => {
        const saved = JSON.parse(sessionStorage.getItem(storageKey(quiz.id)) ?? "null") as Saved | null;
        setAttemptId(data.attemptId);
        if (saved && saved.attemptId === data.attemptId) {
          // Resume after a refresh.
          setAnswers(saved.answers);
          setIndex(Math.min(saved.index, total - 1));
          startedAt.current = saved.startedAt;
        }
      })
      .catch((e: Error) => setError(e.message || "Network problem — check your connection."));
  }, [quiz.id, source, total]);

  useEffect(() => {
    track("quiz_viewed", { quiz_id: quiz.id, user_state: signedIn ? "signed_in" : "guest", source });
    if (source === "push") track("notification_opened", { quiz_id: quiz.id, campaign_id: `quiz-${quiz.id}` });
    startedAt.current = now();
    questionShownAt.current = now();
    start();
  }, [quiz.id, signedIn, source, start]);

  useEffect(() => {
    if (!attemptId) return;
    const saved: Saved = { attemptId, answers, index, startedAt: startedAt.current };
    sessionStorage.setItem(storageKey(quiz.id), JSON.stringify(saved));
  }, [attemptId, answers, index, quiz.id]);

  // Move focus to the new question for keyboard and screen-reader users.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
    questionShownAt.current = now();
  }, [index]);

  function choose(optionId: string) {
    if (!answers[q.id]) {
      track("question_answered", {
        quiz_id: quiz.id,
        question_index: index + 1,
        elapsed_seconds: Math.round((now() - questionShownAt.current) / 1000),
      });
    }
    setAnswers((a) => ({ ...a, [q.id]: optionId }));
  }

  async function submit() {
    if (!attemptId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/attempts/${attemptId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers, durationSeconds: Math.round((now() - startedAt.current) / 1000) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Submission failed.");
      sessionStorage.removeItem(storageKey(quiz.id));
      router.push(`/results/${attemptId}`);
    } catch (e) {
      // Safe to retry: the server only scores an attempt once.
      setError(`${(e as Error).message || "Network problem."} Your answers are saved — try again.`);
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-coral-text">{practice ? "Practice round" : "Current quiz"}</p>
          <h1 className="mt-1 text-2xl font-extrabold leading-tight sm:text-3xl">{quiz.title}</h1>
        </div>
      </div>
      {practice && (
        <p className="mt-3 rounded-xl bg-sky-soft px-4 py-2.5 text-sm text-navy">
          You&apos;ve already completed this quiz — this retake is for practice and won&apos;t change your streak.
        </p>
      )}

      <div className="mt-6">
        <div className="flex justify-between text-sm font-semibold text-muted">
          <span>
            Question <span className="text-ink">{index + 1}</span> of {total}
          </span>
          <span>{answeredCount} answered</span>
        </div>
        <div
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200"
          role="progressbar"
          aria-label="Quiz progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={answeredCount}
        >
          <div className="h-full rounded-full bg-coral transition-all duration-300" style={{ width: `${(answeredCount / total) * 100}%` }} />
        </div>
      </div>

      <form
        className="card mt-5 !pb-0 sm:!pb-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!answers[q.id]) return;
          if (isLast) submit();
          else setIndex((i) => i + 1);
        }}
      >
        <fieldset>
          <legend className="w-full">
            <h2 ref={headingRef} tabIndex={-1} className="text-[1.375rem] font-bold leading-snug outline-none sm:text-2xl">
              {q.prompt}
            </h2>
          </legend>
          <div className="mt-5 grid gap-3">
            {q.options.map((o, i) => {
              const selected = answers[q.id] === o.id;
              return (
                <label
                  key={o.id}
                  className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 text-base font-medium transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${
                    selected ? "border-navy bg-sky-soft shadow-sm" : "border-line bg-white hover:border-sky active:bg-sky-soft/60"
                  }`}
                >
                  <input type="radio" name={`q-${q.id}`} value={o.id} checked={selected} onChange={() => choose(o.id)} className="sr-only" />
                  <span
                    aria-hidden
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-bold ${selected ? "bg-navy text-white" : "bg-sky-soft text-navy"}`}
                  >
                    {LETTERS[i]}
                  </span>
                  <span>{o.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-bad-bg px-4 py-3 text-sm font-medium text-bad">
            {error}{" "}
            {!attemptId && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  start();
                }}
                className="underline"
              >
                Retry
              </button>
            )}
          </p>
        )}

        <div className="sticky bottom-0 -mx-5 mt-6 flex gap-3 border-t border-line bg-white/95 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
          <button type="button" className="btn-ghost flex-1" onClick={() => setIndex((i) => i - 1)} disabled={index === 0} aria-label="Previous question">
            ←<span className="hidden sm:inline"> Back</span>
          </button>
          {isLast ? (
            <button type="submit" className="btn-coral flex-[3] sm:flex-[2]" disabled={!attemptId || answeredCount < total || submitting}>
              {submitting ? "Scoring…" : "Submit answers"}
            </button>
          ) : (
            <button type="submit" className="btn-primary flex-[3] sm:flex-[2]" disabled={!answers[q.id] || !attemptId}>
              Next →
            </button>
          )}
        </div>
        {isLast && answeredCount < total && (
          <p className="pb-4 pt-1 text-center text-sm text-muted sm:mt-3 sm:p-0">Answer every question to submit — use Back to review.</p>
        )}
      </form>
    </div>
  );
}
