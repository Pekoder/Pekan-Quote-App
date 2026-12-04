import { timingSafeEqual } from "node:crypto";
import { errorJson, json } from "@/lib/http";
import { runJobs } from "@/lib/jobs";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";
// Sourcing a new quiz (and optionally polishing it with Claude) can take ~30s on top of publishing.
export const maxDuration = 120;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Scheduler entry point for an external cron (call every minute):
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://your.site/api/cron/tick
 * Idempotent — running it more often, or concurrently, is safe.
 */
async function handle(req: Request) {
  if (!authorized(req)) return errorJson("Unauthorized", 401);
  try {
    return json(await runJobs());
  } catch (err) {
    log.error("cron.tick_failed", { error: (err as Error).message });
    return errorJson("Tick failed", 500);
  }
}

export const GET = handle;
export const POST = handle;
