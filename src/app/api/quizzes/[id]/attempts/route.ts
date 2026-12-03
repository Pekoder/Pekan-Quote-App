import { AttemptError, startAttempt } from "@/lib/attempts";
import { recordEvent } from "@/lib/analytics";
import { ensureGuestId, getCurrentUser } from "@/lib/auth";
import { checkOrigin, errorJson, json, limit } from "@/lib/http";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = checkOrigin(req) ?? limit(req, "start", 30);
  if (blocked) return blocked;
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { source?: string };
  const user = await getCurrentUser();
  const player = { userId: user?.id ?? null, guestId: user ? null : await ensureGuestId() };
  try {
    const result = await startAttempt(player, id, body.source ?? null);
    if (!result.resumed) {
      await recordEvent("quiz_started", { quiz_id: id, attempt_id: result.attemptId, user_state: user ? "signed_in" : "guest", source: body.source });
    }
    return json(result);
  } catch (err) {
    if (err instanceof AttemptError) return errorJson(err.message, err.status);
    throw err;
  }
}
