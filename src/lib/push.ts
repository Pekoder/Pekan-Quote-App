import { sendNotification, setVapidDetails, WebPushError } from "web-push";
import { PUSH_BODY, PUSH_MAX_ATTEMPTS, PUSH_TITLE } from "./config";
import { query } from "./db";
import { log } from "./log";

let configured: boolean | null = null;

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configure(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) {
    configured = false;
    return false;
  }
  setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", pub, priv);
  configured = true;
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export function quizPayload(quizId: string): PushPayload {
  return { title: PUSH_TITLE, body: PUSH_BODY, url: `/quiz/${quizId}?src=push`, tag: `quiz-${quizId}` };
}

/** Pluggable sender so tests can run the queue without a real push service. */
export type PushSender = (
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
) => Promise<void>;

const webPushSender: PushSender = async (sub, payload) => {
  await sendNotification(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    JSON.stringify(payload),
    {
      TTL: 2 * 60 * 60, // a quiz alert is stale once the next quiz is out
      urgency: "normal",
      // Same topic => push service replaces an undelivered duplicate instead of showing two.
      topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32),
    },
  );
};

interface Job {
  id: string;
  quiz_id: string;
  attempts: number;
  subscription_id: string | null;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
  active: boolean | null;
}

export interface QueueStats {
  sent: number;
  retry: number;
  failed: number;
  expired: number;
}

/**
 * Drain the notification queue (separate from publication, so fan-out never delays a quiz going live).
 * Rows are claimed with SKIP LOCKED so several workers can share the load; a row reaches "sent" at most once.
 */
export async function processNotificationQueue(
  opts: { batchSize?: number; maxBatches?: number; sender?: PushSender } = {},
): Promise<QueueStats> {
  const stats: QueueStats = { sent: 0, retry: 0, failed: 0, expired: 0 };
  const sender = opts.sender ?? (configure() ? webPushSender : null);
  if (!sender) {
    const pending = await query("SELECT 1 FROM notification_log WHERE status IN ('pending','retry') LIMIT 1");
    if (pending.length) log.warn("push.not_configured", { hint: "Set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY" });
    return stats;
  }

  // Recover jobs left in "sending" by a crashed worker.
  await query(
    `UPDATE notification_log SET status = 'retry', updated_at = now()
      WHERE status = 'sending' AND updated_at < now() - interval '5 minutes'`,
  );

  const batchSize = opts.batchSize ?? 100;
  for (let b = 0; b < (opts.maxBatches ?? 50); b++) {
    const jobs = await query<Job>(
      `WITH claimed AS (
         UPDATE notification_log SET status = 'sending', attempts = attempts + 1, updated_at = now()
          WHERE id IN (SELECT id FROM notification_log
                        WHERE status IN ('pending','retry') AND next_attempt_at <= now()
                        ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
          RETURNING id, quiz_id, attempts, subscription_id)
       SELECT c.id, c.quiz_id, c.attempts, c.subscription_id, s.endpoint, s.p256dh, s.auth, s.active
         FROM claimed c LEFT JOIN push_subscriptions s ON s.id = c.subscription_id`,
      [batchSize],
    );
    if (jobs.length === 0) break;
    await Promise.all(jobs.map((job) => deliver(job, sender, stats)));
  }
  if (stats.sent + stats.failed + stats.expired + stats.retry > 0) log.info("push.queue_processed", { ...stats });
  return stats;
}

async function deliver(job: Job, sender: PushSender, stats: QueueStats) {
  if (!job.endpoint || !job.active) {
    stats.expired++;
    await query("UPDATE notification_log SET status = 'expired', error_code = 'subscription_inactive', updated_at = now() WHERE id = $1", [job.id]);
    return;
  }
  try {
    await sender({ endpoint: job.endpoint, p256dh: job.p256dh!, auth: job.auth! }, quizPayload(job.quiz_id));
    stats.sent++;
    await query("UPDATE notification_log SET status = 'sent', sent_at = now(), error_code = NULL, updated_at = now() WHERE id = $1", [job.id]);
    await query("UPDATE push_subscriptions SET last_success_at = now() WHERE id = $1", [job.subscription_id]);
  } catch (err) {
    const code = err instanceof WebPushError ? err.statusCode : (err as { statusCode?: number }).statusCode;
    const errorCode = code ? `http_${code}` : ((err as Error).name || "network_error").slice(0, 64);
    if (code === 404 || code === 410) {
      // Subscription expired or the user revoked permission: stop sending to it.
      stats.expired++;
      await query("UPDATE push_subscriptions SET active = false WHERE id = $1", [job.subscription_id]);
      await query("UPDATE notification_log SET status = 'expired', error_code = $2, updated_at = now() WHERE id = $1", [job.id, errorCode]);
    } else if ((!code || code === 429 || code >= 500) && job.attempts < PUSH_MAX_ATTEMPTS) {
      stats.retry++;
      const backoffSec = 30 * 2 ** (job.attempts - 1); // 30s, 60s, ...
      await query(
        `UPDATE notification_log SET status = 'retry', error_code = $2, updated_at = now(),
                next_attempt_at = now() + make_interval(secs => $3) WHERE id = $1`,
        [job.id, errorCode, backoffSec],
      );
    } else {
      stats.failed++;
      await query("UPDATE notification_log SET status = 'failed', error_code = $2, updated_at = now() WHERE id = $1", [job.id, errorCode]);
      log.warn("push.failed", { jobId: job.id, errorCode });
    }
  }
}

/** Send a one-off test notification to a single subscription (settings page "Send test"). */
export async function sendTestPush(sub: { endpoint: string; p256dh: string; auth: string }) {
  if (!configure()) throw new Error("Push is not configured on this server.");
  await webPushSender(sub, { title: "Notifications are on 🎉", body: "We'll let you know when the next quiz drops.", url: "/", tag: "test" });
}
