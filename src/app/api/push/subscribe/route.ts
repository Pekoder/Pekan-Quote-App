import { z } from "zod";
import { ensureGuestId, getCurrentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { checkOrigin, errorJson, json, limit } from "@/lib/http";

const Sub = z.object({
  endpoint: z.string().url().max(2048).refine((u) => u.startsWith("https://"), "Push endpoints must be HTTPS"),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(128) }),
});

/** Store (or refresh) this browser's push subscription for the signed-in user or guest. */
export async function POST(req: Request) {
  const blocked = checkOrigin(req) ?? limit(req, "push", 20);
  if (blocked) return blocked;
  const parsed = Sub.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorJson("Invalid subscription", 400);
  const user = await getCurrentUser();
  const guestId = user ? null : await ensureGuestId();
  const { endpoint, keys } = parsed.data;
  await query(
    `INSERT INTO push_subscriptions (user_id, guest_id, endpoint, p256dh, auth, user_agent, active)
     VALUES ($1, $2, $3, $4, $5, $6, true)
     ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id, guest_id = EXCLUDED.guest_id, p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent, active = true`,
    [user?.id ?? null, guestId, endpoint, keys.p256dh, keys.auth, req.headers.get("user-agent")?.slice(0, 200) ?? null],
  );
  return json({ ok: true });
}
