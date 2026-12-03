"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { saveQuiz, transitionQuiz } from "@/app/actions/admin";
import { MAX_OPTIONS, QUIZ_MAX_QUESTIONS, TOPICS } from "@/lib/config";
import { validateQuizForPublish, type QuestionInput } from "@/lib/validation";

interface Draft {
  title: string;
  description: string;
  topic: string;
  difficulty: string;
  questions: QuestionInput[];
}

const blankQuestion = (topic: string): QuestionInput => ({
  prompt: "",
  explanation: "",
  sourceReference: "",
  topic,
  difficulty: "medium",
  options: [
    { label: "", isCorrect: true },
    { label: "", isCorrect: false },
    { label: "", isCorrect: false },
    { label: "", isCorrect: false },
  ],
});

export function QuizEditor({ quizId, initial }: { quizId: string; initial: Draft }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() =>
    initial.questions.length ? initial : { ...initial, questions: [blankQuestion(initial.topic)] },
  );
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const issues = useMemo(() => validateQuizForPublish(draft), [draft]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function update(fn: (d: Draft) => Draft) {
    setDraft((d) => fn(structuredClone(d)));
    setDirty(true);
    setMsg(null);
  }
  const updateQ = (qi: number, fn: (q: QuestionInput) => void) =>
    update((d) => {
      fn(d.questions[qi]);
      return d;
    });

  function save(thenSubmit: boolean) {
    start(async () => {
      const r = await saveQuiz(quizId, draft);
      if (r.error) return setMsg(r);
      setDirty(false);
      if (thenSubmit) {
        const t = await transitionQuiz(quizId, "submit_review");
        setMsg(t.error ? t : { ok: "Saved and submitted for review." });
      } else setMsg(r);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <section className="card grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="title" className="label">Quiz title</label>
          <input id="title" className="field" value={draft.title} maxLength={120} onChange={(e) => update((d) => ({ ...d, title: e.target.value }))} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="desc" className="label">Short description</label>
          <input id="desc" className="field" value={draft.description} maxLength={400} onChange={(e) => update((d) => ({ ...d, description: e.target.value }))} />
        </div>
        <div>
          <label htmlFor="topic" className="label">Main topic</label>
          <select id="topic" className="field capitalize" value={draft.topic} onChange={(e) => update((d) => ({ ...d, topic: e.target.value }))}>
            {TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="difficulty" className="label">Overall difficulty</label>
          <select id="difficulty" className="field" value={draft.difficulty} onChange={(e) => update((d) => ({ ...d, difficulty: e.target.value }))}>
            {["mixed", "easy", "medium", "hard"].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </section>

      {draft.questions.map((q, qi) => (
        <fieldset key={qi} className="card space-y-4">
          <legend className="sr-only">Question {qi + 1}</legend>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold">Question {qi + 1}</h3>
            <div className="flex gap-1">
              <button type="button" className="rounded-lg px-2 py-1 text-sm hover:bg-slate-100 disabled:opacity-30" aria-label={`Move question ${qi + 1} up`} disabled={qi === 0}
                onClick={() => update((d) => { [d.questions[qi - 1], d.questions[qi]] = [d.questions[qi], d.questions[qi - 1]]; return d; })}>↑</button>
              <button type="button" className="rounded-lg px-2 py-1 text-sm hover:bg-slate-100 disabled:opacity-30" aria-label={`Move question ${qi + 1} down`} disabled={qi === draft.questions.length - 1}
                onClick={() => update((d) => { [d.questions[qi + 1], d.questions[qi]] = [d.questions[qi], d.questions[qi + 1]]; return d; })}>↓</button>
              <button type="button" className="rounded-lg px-2 py-1 text-sm text-bad hover:bg-bad-bg" aria-label={`Delete question ${qi + 1}`}
                onClick={() => update((d) => { d.questions.splice(qi, 1); return d; })}>Delete</button>
            </div>
          </div>
          <div>
            <label htmlFor={`p-${qi}`} className="label">Question</label>
            <textarea id={`p-${qi}`} rows={2} className="field" value={q.prompt} maxLength={400} onChange={(e) => updateQ(qi, (x) => { x.prompt = e.target.value; })} />
          </div>
          <div role="radiogroup" aria-label={`Answer options for question ${qi + 1} — select the correct one`}>
            <p className="label">Answer options <span className="font-normal text-muted">(select the correct one)</span></p>
            <div className="space-y-2">
              {q.options.map((o, oi) => (
                <div key={oi} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`correct-${qi}`}
                    checked={o.isCorrect}
                    aria-label={`Option ${oi + 1} is correct`}
                    className="h-5 w-5 accent-[var(--color-good)]"
                    onChange={() => updateQ(qi, (x) => x.options.forEach((op, i) => (op.isCorrect = i === oi)))}
                  />
                  <input
                    className={`field ${o.isCorrect ? "border-good" : ""}`}
                    value={o.label}
                    maxLength={200}
                    aria-label={`Option ${oi + 1}`}
                    onChange={(e) => updateQ(qi, (x) => { x.options[oi].label = e.target.value; })}
                  />
                  <button type="button" className="rounded-lg px-2 py-2 text-sm text-muted hover:bg-slate-100 disabled:opacity-30" aria-label={`Remove option ${oi + 1}`} disabled={q.options.length <= 2}
                    onClick={() => updateQ(qi, (x) => { x.options.splice(oi, 1); })}>✕</button>
                </div>
              ))}
            </div>
            {q.options.length < MAX_OPTIONS && (
              <button type="button" className="mt-2 text-sm font-semibold text-brand" onClick={() => updateQ(qi, (x) => { x.options.push({ label: "", isCorrect: false }); })}>
                + Add option
              </button>
            )}
          </div>
          <div>
            <label htmlFor={`e-${qi}`} className="label">Explanation <span className="font-normal text-muted">(shown after submission)</span></label>
            <textarea id={`e-${qi}`} rows={2} className="field" value={q.explanation} maxLength={1000} onChange={(e) => updateQ(qi, (x) => { x.explanation = e.target.value; })} />
          </div>
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <div>
              <label htmlFor={`s-${qi}`} className="label">Source / reference <span className="font-normal text-muted">(internal)</span></label>
              <input id={`s-${qi}`} className="field" value={q.sourceReference} maxLength={400} onChange={(e) => updateQ(qi, (x) => { x.sourceReference = e.target.value; })} />
            </div>
            <div>
              <label htmlFor={`d-${qi}`} className="label">Difficulty</label>
              <select id={`d-${qi}`} className="field" value={q.difficulty ?? "medium"} onChange={(e) => updateQ(qi, (x) => { x.difficulty = e.target.value; })}>
                {["easy", "medium", "hard"].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>
        </fieldset>
      ))}

      {draft.questions.length < QUIZ_MAX_QUESTIONS && (
        <button type="button" className="btn-ghost w-full border-dashed" onClick={() => update((d) => ({ ...d, questions: [...d.questions, blankQuestion(d.topic)] }))}>
          + Add question
        </button>
      )}

      <div className="sticky bottom-0 -mx-4 border-t border-line bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm" aria-live="polite">
            {msg?.error ? <span className="text-bad">{msg.error}</span> : msg?.ok ? <span className="text-good">{msg.ok}</span> : dirty ? <span className="text-muted">Unsaved changes</span> : <span className="text-muted">All changes saved</span>}
            {" · "}
            {issues.length === 0 ? <span className="font-semibold text-good">Ready for review</span> : <span className="text-bad">{issues.length} issue(s) to fix before review</span>}
          </p>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => save(false)}>{pending ? "Saving…" : "Save draft"}</button>
            <button type="button" className="btn-primary" disabled={pending || issues.length > 0} onClick={() => save(true)}>Save &amp; submit for review</button>
          </div>
        </div>
      </div>
    </div>
  );
}
