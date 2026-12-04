import { log } from "./log";
import { runSchedulerTick, type TickOutcome } from "./publisher";
import { processNotificationQueue, type QueueStats } from "./push";
import { ensureRuntimeSchema } from "./schema";
import { ensureQuizSupply, type SupplyOutcome } from "./sourcing/supply";

/**
 * One scheduler pass:
 *  1. publish the current slot if it's due,
 *  2. send queued push notifications,
 *  3. top up the reserve of approved quizzes (questions sourced automatically),
 *  4. if the slot had nothing to publish, try again with the quiz that was just created.
 */
export async function runJobs(): Promise<{ tick: TickOutcome; push: QueueStats; supply: SupplyOutcome | { status: "error"; error: string } }> {
  await ensureRuntimeSchema();
  let tick = await runSchedulerTick();
  const push = await processNotificationQueue();
  let supply: SupplyOutcome | { status: "error"; error: string };
  try {
    supply = await ensureQuizSupply();
  } catch (err) {
    // Sourcing problems must never stop publishing or notifications.
    supply = { status: "error", error: (err as Error).message };
    log.error("sourcing.failed", { error: supply.error });
  }
  if (tick.status === "no_quiz" && supply.status === "created") {
    tick = await runSchedulerTick();
    if (tick.status === "published") {
      const more = await processNotificationQueue();
      for (const k of Object.keys(push) as (keyof QueueStats)[]) push[k] += more[k];
    }
  }
  return { tick, push, supply };
}

let started = false;

/**
 * Optional in-process scheduler (ENABLE_INTERNAL_SCHEDULER=true) for single-server deployments.
 * Ticks every 30s; correctness never depends on it running exactly once, because
 * slot claiming and notification enqueueing are idempotent.
 */
export function startInternalScheduler(intervalMs = 30_000) {
  if (started) return;
  started = true;
  const run = () =>
    runJobs().catch((err) => log.error("scheduler.tick_failed", { error: (err as Error).message }));
  setTimeout(run, 2_000);
  setInterval(run, intervalMs).unref?.();
  log.info("scheduler.internal_started", { intervalMs });
}
