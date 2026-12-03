import { queryOne } from "@/lib/db";
import { json } from "@/lib/http";
import { slotStart } from "@/lib/schedule";

export const dynamic = "force-dynamic";

/** Liveness + scheduler health for uptime monitors: 503 if the current slot is overdue. */
export async function GET() {
  try {
    const slot = await queryOne<{ status: string; retry_count: number; last_error: string | null }>(
      "SELECT status, retry_count, last_error FROM release_slots WHERE scheduled_at = $1",
      [slotStart()],
    );
    const minutesIntoSlot = (Date.now() - slotStart().getTime()) / 60_000;
    const overdue = minutesIntoSlot > 5 && slot?.status !== "published";
    return json(
      { ok: !overdue, db: "up", currentSlot: { startedAt: slotStart(), status: slot?.status ?? "not_created", lastError: slot?.last_error ?? null } },
      { status: overdue ? 503 : 200 },
    );
  } catch {
    return json({ ok: false, db: "down" }, { status: 503 });
  }
}
