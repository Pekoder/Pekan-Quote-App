import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteDraft, publishQuizNow, transitionQuiz } from "@/app/actions/admin";
import { ActionButton } from "@/components/admin/ActionButton";
import { QuizEditor } from "@/components/admin/QuizEditor";
import { SchedulePicker } from "@/components/admin/SchedulePicker";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { LocalTime } from "@/components/LocalTime";
import { REPEAT_WINDOW_DAYS } from "@/lib/config";
import { query } from "@/lib/db";
import { loadQuiz, toQuizInput } from "@/lib/quizzes";
import { upcomingSlots } from "@/lib/schedule";
import { promptSimilarity, SIMILARITY_THRESHOLD, validateQuizForPublish } from "@/lib/validation";

export default async function AdminQuizPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quiz = await loadQuiz(id);
  if (!quiz) notFound();
  const issues = validateQuizForPublish(toQuizInput(quiz));

  // Repeat check: compare against recently published and queued questions from other quizzes.
  const others = await query<{ prompt: string; title: string; status: string }>(
    `SELECT qu.prompt, q.title, q.status FROM questions qu JOIN quizzes q ON q.id = qu.quiz_id
      WHERE q.id <> $1 AND (q.status IN ('approved','in_review') OR (q.status = 'published' AND q.published_at > now() - make_interval(days => $2)))`,
    [id, REPEAT_WINDOW_DAYS],
  );
  const repeats = quiz.questions.flatMap((qq, i) => {
    const match = others.find((o) => promptSimilarity(o.prompt, qq.prompt) >= SIMILARITY_THRESHOLD);
    return match ? [{ question: i + 1, message: `Similar to "${match.prompt}" in ${match.title} (${match.status.replace("_", " ")}).` }] : [];
  });

  const taken = await query<{ scheduled_at: Date }>(
    "SELECT scheduled_at FROM release_slots WHERE scheduled_at > now() AND (quiz_id IS NOT NULL OR status <> 'pending') AND quiz_id IS DISTINCT FROM $1",
    [id],
  );
  const takenSet = new Set(taken.map((t) => t.scheduled_at.getTime()));
  const freeSlots = upcomingSlots(36).filter((s) => !takenSet.has(s.getTime())).map((s) => s.toISOString());

  const deliveries =
    quiz.status === "published" || quiz.status === "retired"
      ? await query<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM notification_log WHERE quiz_id = $1 GROUP BY status", [id])
      : [];
  const attempts =
    quiz.status === "published" || quiz.status === "retired"
      ? await query<{ n: number; avg: number | null }>(
          "SELECT count(*)::int AS n, round(avg(score::numeric / nullif(total, 0)) * 100)::int AS avg FROM quiz_attempts WHERE quiz_id = $1 AND status = 'submitted' AND is_official",
          [id],
        )
      : [];

  const act = (a: Parameters<typeof transitionQuiz>[1]) => transitionQuiz.bind(null, id, a);

  return (
    <div className="space-y-6">
      <Link href="/admin" className="text-sm font-semibold text-brand hover:underline">← All quizzes</Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-extrabold">{quiz.title}</h1>
            <StatusBadge status={quiz.status} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {quiz.published_at ? <>Published <LocalTime iso={quiz.published_at.toISOString()} /></> : <>Last edited <LocalTime iso={quiz.updated_at.toISOString()} /></>}
            {quiz.scheduled_at && quiz.status === "approved" && <> · Scheduled for <LocalTime iso={quiz.scheduled_at.toISOString()} /></>}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {quiz.status === "draft" && (
            <>
              <ActionButton action={act("submit_review")} label="Submit for review" className="btn-primary" />
              <ActionButton action={deleteDraft.bind(null, id)} label="Delete draft" className="btn-danger" confirm="Delete this draft permanently?" />
            </>
          )}
          {quiz.status === "in_review" && (
            <>
              <ActionButton action={act("approve")} label="Approve" className="btn-primary" />
              <ActionButton action={act("back_to_draft")} label="Send back to draft" />
            </>
          )}
          {quiz.status === "approved" && (
            <>
              <ActionButton
                action={publishQuizNow.bind(null, id)}
                label="Publish now"
                className="btn-coral"
                confirm="Publish immediately and notify subscribers?"
              />
              <ActionButton action={act("back_to_draft")} label="Back to draft" />
            </>
          )}
          {quiz.status === "published" && (
            <ActionButton action={act("retire")} label="Unpublish" className="btn-danger" confirm="Unpublish this quiz? Players will no longer be able to open it." />
          )}
          {quiz.status === "retired" && <ActionButton action={act("restore")} label="Restore to archive" />}
        </div>
      </header>

      {(quiz.status === "published" || quiz.status === "retired") && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Completed (official)" value={attempts[0]?.n ?? 0} />
          <Stat label="Average score" value={attempts[0]?.avg != null ? `${attempts[0].avg}%` : "—"} />
          <Stat label="Pushes sent" value={deliveries.find((d) => d.status === "sent")?.n ?? 0} />
          <Stat
            label="Push failed / expired"
            value={(deliveries.find((d) => d.status === "failed")?.n ?? 0) + (deliveries.find((d) => d.status === "expired")?.n ?? 0)}
          />
        </section>
      )}

      {quiz.status === "approved" && (
        <section className="card">
          <h2 className="text-lg font-bold">Release slot</h2>
          <p className="mt-1 text-sm text-muted">
            Assign a specific two-hour slot, or leave it in the pool — unassigned approved quizzes are released oldest-first.
          </p>
          <SchedulePicker quizId={id} current={quiz.scheduled_at?.toISOString() ?? null} slots={freeSlots} />
        </section>
      )}

      {(issues.length > 0 || repeats.length > 0) && (
        <section className="space-y-3">
          {issues.length > 0 && (
            <div className="rounded-2xl border border-bad/30 bg-bad-bg p-4" role="status">
              <h2 className="font-bold text-bad">Can&apos;t be published yet — {issues.length} issue{issues.length > 1 ? "s" : ""}</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-bad">
                {issues.map((i, n) => (
                  <li key={n}>{i.question ? `Question ${i.question}: ` : ""}{i.message}</li>
                ))}
              </ul>
            </div>
          )}
          {repeats.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
              <h2 className="font-bold text-amber-900">Possible repeats (last {REPEAT_WINDOW_DAYS} days or queued)</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
                {repeats.map((r, n) => (
                  <li key={n}>Question {r.question}: {r.message}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {quiz.status === "draft" ? (
        <QuizEditor
          quizId={id}
          initial={{
            title: quiz.title,
            description: quiz.description,
            topic: quiz.topic,
            difficulty: quiz.difficulty,
            questions: toQuizInput(quiz).questions,
          }}
        />
      ) : (
        <section aria-labelledby="preview-h" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="preview-h" className="text-lg font-bold">Preview (read-only)</h2>
            {quiz.status === "in_review" || quiz.status === "approved" ? (
              <p className="text-sm text-muted">Move back to draft to edit.</p>
            ) : (
              <p className="text-sm text-muted">Published quizzes are locked so scores stay consistent.</p>
            )}
          </div>
          <p className="text-muted">{quiz.description}</p>
          <ol className="space-y-3">
            {quiz.questions.map((q, i) => (
              <li key={q.id} className="card">
                <p className="font-bold">
                  {i + 1}. {q.prompt} <span className="ml-1 chip">{q.difficulty}</span>
                </p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {q.options.map((o) => (
                    <li key={o.id} className={`rounded-lg border px-3 py-2 text-sm ${o.isCorrect ? "border-good/40 bg-good-bg font-semibold" : "border-line"}`}>
                      {o.label} {o.isCorrect && <span className="text-good">✓</span>}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-sm"><strong>Explanation:</strong> {q.explanation || <em className="text-bad">missing</em>}</p>
                <p className="mt-1 text-sm text-muted"><strong>Source:</strong> {q.sourceReference || <em className="text-bad">missing</em>}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-black">{value}</p>
    </div>
  );
}
