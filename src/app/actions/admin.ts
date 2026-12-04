"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { query, queryOne, tx } from "@/lib/db";
import { runJobs } from "@/lib/jobs";
import { log } from "@/lib/log";
import { publishNow } from "@/lib/publisher";
import { loadQuiz, toQuizInput, writeQuizContent, type QuizStatus } from "@/lib/quizzes";
import { isSlotBoundary } from "@/lib/schedule";
import { validateQuizForPublish } from "@/lib/validation";
import { TOPICS } from "@/lib/config";

export interface ActionResult {
  ok?: string;
  error?: string;
}

export async function createQuiz() {
  const admin = await requireAdmin();
  const row = await queryOne<{ id: string }>(
    "INSERT INTO quizzes (title, status, created_by) VALUES ('Untitled quiz', 'draft', $1) RETURNING id",
    [admin.id],
  );
  redirect(`/admin/quizzes/${row!.id}`);
}

const QuizContent = z.object({
  title: z.string().max(120),
  description: z.string().max(400).default(""),
  topic: z.enum(TOPICS),
  difficulty: z.enum(["easy", "medium", "hard", "mixed"]),
  questions: z
    .array(
      z.object({
        prompt: z.string().max(400),
        explanation: z.string().max(1000),
        sourceReference: z.string().max(400),
        topic: z.string().max(40).optional(),
        difficulty: z.enum(["easy", "medium", "hard"]).optional(),
        options: z.array(z.object({ label: z.string().max(200), isCorrect: z.boolean() })).max(6),
      }),
    )
    .max(20),
});

export async function saveQuiz(quizId: string, content: unknown): Promise<ActionResult> {
  await requireAdmin();
  const parsed = QuizContent.safeParse(content);
  if (!parsed.success) return { error: `Invalid content: ${parsed.error.issues[0].message}` };
  try {
    await tx(async (c) => {
      const { rows } = await c.query<{ status: QuizStatus }>("SELECT status FROM quizzes WHERE id = $1 FOR UPDATE", [quizId]);
      if (!rows[0]) throw new Error("Quiz not found.");
      if (rows[0].status !== "draft") throw new Error("Only drafts can be edited. Move the quiz back to draft first.");
      await writeQuizContent(c, quizId, parsed.data);
    });
  } catch (err) {
    return { error: (err as Error).message };
  }
  revalidatePath(`/admin/quizzes/${quizId}`);
  return { ok: "Saved." };
}

const TRANSITIONS: Record<string, { from: QuizStatus[]; to: QuizStatus; validate?: boolean }> = {
  submit_review: { from: ["draft"], to: "in_review", validate: true },
  approve: { from: ["in_review"], to: "approved", validate: true },
  back_to_draft: { from: ["in_review", "approved"], to: "draft" },
  retire: { from: ["published"], to: "retired" },
  restore: { from: ["retired"], to: "published" },
};

export async function transitionQuiz(quizId: string, action: keyof typeof TRANSITIONS): Promise<ActionResult> {
  const admin = await requireAdmin();
  const t = TRANSITIONS[action];
  if (!t) return { error: "Unknown action." };
  try {
    await tx(async (c) => {
      const quiz = await loadQuiz(quizId, c);
      if (!quiz) throw new Error("Quiz not found.");
      if (!t.from.includes(quiz.status)) throw new Error(`Can't do that while the quiz is ${quiz.status.replace("_", " ")}.`);
      if (t.validate) {
        const issues = validateQuizForPublish(toQuizInput(quiz));
        if (issues.length) throw new Error(`Fix ${issues.length} issue(s) first: ${issues[0].question ? `Q${issues[0].question}: ` : ""}${issues[0].message}`);
      }
      if (t.to === "draft") {
        await c.query("UPDATE release_slots SET quiz_id = NULL WHERE quiz_id = $1 AND status = 'pending'", [quizId]);
      }
      await c.query(
        `UPDATE quizzes SET status = $2, updated_at = now(),
                approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END,
                reviewed_by = CASE WHEN $2 = 'approved' THEN $3::uuid ELSE reviewed_by END,
                scheduled_at = CASE WHEN $2 = 'draft' THEN NULL ELSE scheduled_at END
          WHERE id = $1`,
        [quizId, t.to, admin.id],
      );
    });
  } catch (err) {
    return { error: (err as Error).message };
  }
  log.info("admin.transition", { quizId, action, by: admin.id });
  revalidatePath("/admin", "layout");
  revalidatePath("/");
  return { ok: "Updated." };
}

/** Assign an approved quiz to a future release slot (or clear the assignment with slotIso = null). */
export async function scheduleQuiz(quizId: string, slotIso: string | null): Promise<ActionResult> {
  await requireAdmin();
  try {
    await tx(async (c) => {
      const { rows } = await c.query<{ status: QuizStatus }>("SELECT status FROM quizzes WHERE id = $1 FOR UPDATE", [quizId]);
      if (rows[0]?.status !== "approved") throw new Error("Only approved quizzes can be scheduled.");
      await c.query("UPDATE release_slots SET quiz_id = NULL WHERE quiz_id = $1 AND status = 'pending'", [quizId]);
      if (slotIso) {
        const at = new Date(slotIso);
        if (Number.isNaN(at.getTime()) || !isSlotBoundary(at)) throw new Error("Pick a valid release slot.");
        if (at.getTime() <= Date.now()) throw new Error("That slot has already started.");
        const res = await c.query(
          `INSERT INTO release_slots (scheduled_at, quiz_id) VALUES ($1, $2)
           ON CONFLICT (scheduled_at) DO UPDATE SET quiz_id = EXCLUDED.quiz_id, updated_at = now()
             WHERE release_slots.status = 'pending' AND release_slots.quiz_id IS NULL`,
          [at, quizId],
        );
        if (res.rowCount !== 1) throw new Error("That slot already has a quiz assigned.");
      }
      await c.query("UPDATE quizzes SET scheduled_at = $2, updated_at = now() WHERE id = $1", [quizId, slotIso ? new Date(slotIso) : null]);
    });
  } catch (err) {
    return { error: (err as Error).message };
  }
  revalidatePath("/admin", "layout");
  return { ok: slotIso ? "Scheduled." : "Removed from schedule — it stays in the auto-release pool." };
}

export async function publishQuizNow(quizId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const { enqueued } = await publishNow(quizId);
    log.info("admin.publish_now_requested", { quizId, by: admin.id });
    runJobs().catch(() => {}); // start notification fan-out right away
    revalidatePath("/", "layout");
    return { ok: `Published. ${enqueued} notification(s) queued.` };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function deleteDraft(quizId: string): Promise<ActionResult> {
  await requireAdmin();
  const rows = await query("DELETE FROM quizzes WHERE id = $1 AND status = 'draft' RETURNING id", [quizId]);
  if (!rows.length) return { error: "Only drafts can be deleted." };
  redirect("/admin");
}

export async function runSchedulerNow(): Promise<ActionResult> {
  await requireAdmin();
  try {
    const { tick, push, supply } = await runJobs();
    revalidatePath("/", "layout");
    const tickMsg = {
      published: "Published the current slot's quiz.",
      already_published: "Current slot is already published.",
      busy: "Another worker is publishing right now.",
      no_quiz: "No approved quiz available for the current slot.",
    }[tick.status];
    const supplyMsg =
      supply.status === "created"
        ? ` Added a new ${supply.source === "opentdb" ? "Open Trivia DB" : supply.source === "bank" ? "question-bank" : "encore"} quiz to the pool.`
        : supply.status === "waiting"
          ? ` Auto-supply: ${supply.reason}.`
          : supply.status === "error"
            ? ` Auto-supply failed: ${supply.error}.`
            : "";
    return { ok: `${tickMsg} Push: ${push.sent} sent, ${push.retry} retrying, ${push.failed} failed, ${push.expired} expired.${supplyMsg}` };
  } catch (err) {
    return { error: (err as Error).message };
  }
}
