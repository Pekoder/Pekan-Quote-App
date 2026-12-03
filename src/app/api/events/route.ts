import { z } from "zod";
import { EVENT_PROPS, recordEvent } from "@/lib/analytics";
import { checkOrigin, limit } from "@/lib/http";

const Body = z.object({ name: z.string().max(64), props: z.record(z.string(), z.unknown()).default({}) });

export async function POST(req: Request) {
  const blocked = checkOrigin(req) ?? limit(req, "events", 120);
  if (blocked) return blocked;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (parsed.success && EVENT_PROPS[parsed.data.name]) await recordEvent(parsed.data.name, parsed.data.props);
  return new Response(null, { status: 204 });
}
