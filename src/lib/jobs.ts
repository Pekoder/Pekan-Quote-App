import { log } from "./log";
import { runSchedulerTick, type TickOutcome } from "./publisher";
import { processNotificationQueue, type QueueStats } from "./push";

/** One scheduler pass: publish the current slot if due, then drain the notification queue. */
export async function runJobs(): Promise<{ tick: TickOutcome; push: QueueStats }> {
  const tick = await runSchedulerTick();
  const push = await processNotificationQueue();
  return { tick, push };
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
