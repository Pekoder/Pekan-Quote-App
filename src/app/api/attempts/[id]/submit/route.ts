import { z } from "zod";
import { AttemptError, submitAttempt } from "@/lib/attempts";
import { recordEvent } from "@/lib/analytics";
import { getPlayer } from "@/lib/auth";
import { checkOrigin, errorJson, json, limit } from "@/lib/http";

const Body = z.object({
  answers: z.record(z.string().uuid(), z.string().uuid()),
  durationSeconds: z.number().nonnegative().max(86_400).optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = checkOrigin(req) ?? limit(req, "submit", 30);
  if (blocked) return blocked;
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorJson("Invalid submission", 400);
  try {
    const result = await submitAttempt(id, await getPlayer(), parsed.data.answers);
    if (!result.alreadySubmitted) {
      await recordEvent("quiz_submitted", {
        attempt_id: id,
        score: result.score,
        total: result.total,
        official: result.isOfficial,
        duration_seconds: parsed.data.durationSeconds,
      });
    }
    return json(result);
  } catch (err) {
    if (err instanceof AttemptError) return errorJson(err.message, err.status);
    throw err;
  }
}
