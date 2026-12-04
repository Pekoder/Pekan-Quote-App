import type { PoolClient } from "pg";
import { query, tx } from "./db";
import { loadQuiz, toQuizInput } from "./quizzes";
import { SLOT_MS } from "./config";
import { ensureRuntimeSchema } from "./schema";
import { slotStart } from "./schedule";
import { validateQuizForPublish } from "./validation";
import { log } from "./log";

export type TickOutcome =
  | { status: "published"; slot: string; quizId: string; enqueued: number }
  | { status: "already_published"; slot: string }
  | { status: "busy"; slot: string }
  | { status: "no_quiz"; slot: string };

/**
 * Release-slot publisher. Safe to call as often as you like, from any number of
 * processes at once (cron, in-process interval, admin button):
 *
 *  1. Ensures a row exists for the current release slot (SLOT_HOURS long, UTC).
 *  2. Marks earlier slots that never published as "missed" (we never back-fill
 *     old slots — that would fire a burst of stale notifications).
 *  3. Claims the current slot with FOR UPDATE SKIP LOCKED. If it's still pending,
 *     publishes the assigned quiz — or the oldest approved quiz in the pool — and
 *     enqueues notifications in the same transaction.
 *  4. If no valid approved quiz exists, nothing unreviewed is published; the slot
 *     stays pending and is retried on the next tick until the slot ends.
 */
export async function runSchedulerTick(now: Date = new Date()): Promise<TickOutcome> {
  await ensureRuntimeSchema();
  const slot = slotStart(now);
  const slotIso = slot.toISOString();

  await dropMisalignedSlots();
  await query("INSERT INTO release_slots (scheduled_at) VALUES ($1) ON CONFLICT (scheduled_at) DO NOTHING", [slot]);
  const missed = await query<{ scheduled_at: Date; quiz_id: string | null }>(
    `UPDATE release_slots SET status = 'missed', quiz_id = NULL, updated_at = now(),
            last_error = coalesce(last_error, 'Slot ended before it could be published')
      WHERE status = 'pending' AND scheduled_at < $1
      RETURNING scheduled_at, quiz_id`,
    [slot],
  );
  if (missed.length) {
    // Quizzes that were assigned to a missed slot go back into the approved pool.
    await query("UPDATE quizzes SET scheduled_at = NULL WHERE status = 'approved' AND scheduled_at < $1", [slot]);
    log.warn("scheduler.missed_slots", { slots: missed.map((m) => m.scheduled_at.toISOString()) });
  }

  return tx(async (c) => {
    const { rows } = await c.query<{ id: string; status: string; quiz_id: string | null }>(
      "SELECT id, status, quiz_id FROM release_slots WHERE scheduled_at = $1 FOR UPDATE SKIP LOCKED",
      [slot],
    );
    const row = rows[0];
    if (!row) return { status: "busy", slot: slotIso } as const; // another worker holds it right now
    if (row.status === "published") return { status: "already_published", slot: slotIso } as const;

    const quizId = await pickQuizForSlot(c, row.quiz_id);
    if (!quizId) {
      await c.query(
        `UPDATE release_slots SET retry_count = retry_count + 1, last_error = 'No approved quiz available', updated_at = now()
          WHERE id = $1`,
        [row.id],
      );
      log.warn("scheduler.no_quiz", { slot: slotIso });
      return { status: "no_quiz", slot: slotIso } as const;
    }

    const enqueued = await publishQuizTx(c, quizId, now);
    await c.query(
      `UPDATE release_slots SET status = 'published', quiz_id = $2, published_at = $3, last_error = NULL, updated_at = now()
        WHERE id = $1`,
      [row.id, quizId, now],
    );
    log.info("scheduler.published", { slot: slotIso, quizId, enqueued });
    return { status: "published", slot: slotIso, quizId, enqueued } as const;
  });
}

/**
 * If RELEASE_INTERVAL_HOURS changes, pending slots on the old grid would never come round.
 * Drop them and return any quizzes pinned to them to the pool.
 */
async function dropMisalignedSlots() {
  const dropped = await query<{ quiz_id: string | null }>(
    `DELETE FROM release_slots
      WHERE status = 'pending' AND (extract(epoch FROM scheduled_at) * 1000)::bigint % $1 <> 0
      RETURNING quiz_id`,
    [SLOT_MS],
  );
  const ids = dropped.map((d) => d.quiz_id).filter(Boolean);
  if (ids.length) await query("UPDATE quizzes SET scheduled_at = NULL WHERE id = ANY($1::uuid[])", [ids]);
  if (dropped.length) log.warn("scheduler.realigned_slots", { dropped: dropped.length });
}

/**
 * The slot's assigned quiz if it's approved and valid; otherwise the oldest valid approved,
 * unassigned quiz, with admin-written quizzes ahead of automatic ones (then the API, the
 * built-in bank and encores).
 */
async function pickQuizForSlot(c: PoolClient, assigned: string | null): Promise<string | null> {
  const candidates: string[] = [];
  if (assigned) candidates.push(assigned);
  const { rows } = await c.query<{ id: string }>(
    `SELECT q.id FROM quizzes q
      WHERE q.status = 'approved'
        AND NOT EXISTS (SELECT 1 FROM release_slots s WHERE s.quiz_id = q.id AND s.status = 'pending')
      ORDER BY CASE q.source WHEN 'manual' THEN 0 WHEN 'opentdb' THEN 1 WHEN 'bank' THEN 2 ELSE 3 END,
               q.approved_at NULLS LAST, q.created_at
      LIMIT 10
      FOR UPDATE SKIP LOCKED`,
  );
  candidates.push(...rows.map((r) => r.id));

  for (const id of candidates) {
    const quiz = await loadQuiz(id, c);
    if (!quiz || quiz.status !== "approved") continue;
    const issues = validateQuizForPublish(toQuizInput(quiz));
    if (issues.length === 0) return id;
    log.error("scheduler.invalid_quiz_skipped", { quizId: id, issues: issues.map((i) => i.message) });
  }
  return null;
}

/**
 * Mark a quiz published and enqueue one notification job per eligible push subscription.
 * Enqueueing is idempotent via unique(quiz_id, subscription_id).
 */
export async function publishQuizTx(c: PoolClient, quizId: string, now: Date = new Date()): Promise<number> {
  const { rowCount } = await c.query(
    `UPDATE quizzes SET status = 'published', published_at = $2, updated_at = now()
      WHERE id = $1 AND status = 'approved'`,
    [quizId, now],
  );
  if (rowCount !== 1) throw new Error(`Quiz ${quizId} is not approved`);
  return enqueueNotifications(c, quizId);
}

export async function enqueueNotifications(c: PoolClient, quizId: string): Promise<number> {
  const res = await c.query(
    `INSERT INTO notification_log (quiz_id, subscription_id, user_id, channel, status)
     SELECT $1, s.id, s.user_id, 'web_push', 'pending'
       FROM push_subscriptions s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.active AND (u.id IS NULL OR u.quiz_alerts)
     ON CONFLICT (quiz_id, subscription_id) DO NOTHING`,
    [quizId],
  );
  return res.rowCount ?? 0;
}

/**
 * Admin override: publish an approved quiz immediately. If the current slot hasn't
 * published yet, the quiz fills it (so the scheduler won't publish a second one).
 */
export async function publishNow(quizId: string, now: Date = new Date()) {
  const slot = slotStart(now);
  return tx(async (c) => {
    const quiz = await loadQuiz(quizId, c);
    if (!quiz || quiz.status !== "approved") throw new Error("Only approved quizzes can be published.");
    const issues = validateQuizForPublish(toQuizInput(quiz));
    if (issues.length) throw new Error(`Quiz failed validation: ${issues[0].message}`);

    await c.query("SELECT id FROM quizzes WHERE id = $1 FOR UPDATE", [quizId]);
    await c.query("UPDATE release_slots SET quiz_id = NULL WHERE quiz_id = $1 AND status = 'pending'", [quizId]);
    await c.query("INSERT INTO release_slots (scheduled_at) VALUES ($1) ON CONFLICT (scheduled_at) DO NOTHING", [slot]);
    const enqueued = await publishQuizTx(c, quizId, now);
    await c.query(
      `UPDATE release_slots SET status = 'published', quiz_id = $2, published_at = $3, last_error = NULL, updated_at = now()
        WHERE scheduled_at = $1 AND status = 'pending'`,
      [slot, quizId, now],
    );
    log.info("admin.publish_now", { quizId, enqueued });
    return { enqueued };
  });
}
