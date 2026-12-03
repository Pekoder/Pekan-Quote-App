import { query } from "./db";
import { log } from "./log";

/** Events from PRD §16. Properties are whitelisted; no user ids or answer-level data are stored. */
export const EVENT_PROPS: Record<string, string[]> = {
  quiz_viewed: ["quiz_id", "user_state", "source"],
  quiz_started: ["quiz_id", "attempt_id", "user_state", "source"],
  question_answered: ["quiz_id", "question_index", "elapsed_seconds"],
  quiz_submitted: ["quiz_id", "attempt_id", "score", "total", "duration_seconds", "official"],
  notification_prompt_shown: ["placement", "user_state"],
  notification_permission_changed: ["permission_state", "browser_family"],
  notification_opened: ["quiz_id", "campaign_id"],
  return_visit: ["days_since_last_visit"],
};

export function sanitizeProps(name: string, props: Record<string, unknown>): Record<string, string | number | boolean> | null {
  const allowed = EVENT_PROPS[name];
  if (!allowed) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const key of allowed) {
    const v = props[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
    else if (typeof v === "boolean") out[key] = v;
    else if (typeof v === "string") out[key] = v.slice(0, 64);
  }
  return out;
}

export async function recordEvent(name: string, props: Record<string, unknown> = {}) {
  const clean = sanitizeProps(name, props);
  if (!clean) return;
  try {
    await query("INSERT INTO analytics_events (name, props) VALUES ($1, $2)", [name, clean]);
  } catch (err) {
    log.warn("analytics.write_failed", { name, error: (err as Error).message });
  }
}
