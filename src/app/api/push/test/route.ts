import { z } from "zod";
import { queryOne } from "@/lib/db";
import { checkOrigin, errorJson, json, limit } from "@/lib/http";
import { sendTestPush } from "@/lib/push";

/** Send a test notification to the caller's own subscription. */
export async function POST(req: Request) {
  const blocked = checkOrigin(req) ?? limit(req, "push-test", 3);
  if (blocked) return blocked;
  const parsed = z.object({ endpoint: z.string().url() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorJson("Invalid request", 400);
  const sub = await queryOne<{ endpoint: string; p256dh: string; auth: string }>(
    "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = $1 AND active",
    [parsed.data.endpoint],
  );
  if (!sub) return errorJson("Subscription not found", 404);
  try {
    await sendTestPush(sub);
    return json({ ok: true });
  } catch (err) {
    return errorJson((err as Error).message || "Push failed", 502);
  }
}
