import { z } from "zod";
import { query } from "@/lib/db";
import { checkOrigin, errorJson, json } from "@/lib/http";

/** Deactivate a subscription. Knowing the (secret, unguessable) endpoint URL is proof of ownership. */
export async function POST(req: Request) {
  const blocked = checkOrigin(req);
  if (blocked) return blocked;
  const parsed = z.object({ endpoint: z.string().url() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorJson("Invalid request", 400);
  await query("UPDATE push_subscriptions SET active = false WHERE endpoint = $1", [parsed.data.endpoint]);
  return json({ ok: true });
}
