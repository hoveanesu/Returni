// Simple per-server request limiter for public endpoints.
// Limit: each server instance keeps its own counts, so this slows down abuse and
// accidental floods but is not a hard global limit. Many customers can share one
// mobile-network address, so keep the limits generous.
const hits = new Map<string, { n: number; reset: number }>();

export function rateLimit(
  req: Request,
  scope: string,
  max: number,
  windowMs: number
): Response | null {
  const ip =
    (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  const key = scope + ":" + ip;
  const now = Date.now();

  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }

  const cur = hits.get(key);
  if (!cur || cur.reset <= now) {
    hits.set(key, { n: 1, reset: now + windowMs });
    return null;
  }
  cur.n += 1;
  if (cur.n > max) {
    return Response.json(
      { ok: false, error: "Too many attempts. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((cur.reset - now) / 1000)) } }
    );
  }
  return null;
}
