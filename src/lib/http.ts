import { clientIp, rateLimit } from "./ratelimit";

export function json(data: unknown, init: ResponseInit = {}) {
  return Response.json(data, { ...init, headers: { "Cache-Control": "no-store", ...init.headers } });
}

export function errorJson(message: string, status: number, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, { status });
}

/**
 * CSRF defence for cookie-authenticated JSON endpoints: browsers always send Origin on
 * cross-site POSTs, so require it to match our host when present.
 */
export function checkOrigin(req: Request): Response | null {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    if (new URL(origin).host === host) return null;
  } catch {
    /* fall through */
  }
  return errorJson("Cross-site request blocked", 403);
}

export function limit(req: Request, bucket: string, max: number, windowMs = 60_000): Response | null {
  const r = rateLimit(`${bucket}:${clientIp(req.headers)}`, max, windowMs);
  return r.ok ? null : errorJson("Too many requests — slow down a little.", 429, { retryAfter: r.retryAfterSec });
}
