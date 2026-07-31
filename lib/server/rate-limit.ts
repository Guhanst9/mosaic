const buckets = new Map<string, number[]>();

/**
 * Client IP for rate-limit keying. The left-most X-Forwarded-For entry is whatever the client
 * sent and is trivially spoofable to bypass every public limit — never key on it. Prefer the
 * platform-provided x-real-ip; otherwise use the right-most XFF hop, appended by our own proxy.
 */
export function getClientIp(request: { headers: { get(name: string): string | null } }): string {
  const realIp = request.headers.get("x-real-ip");
  if (realIp?.trim()) return realIp.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map(part => part.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return "local";
}

/** Sliding-window limiter shared by every unauthenticated public-report route. */
export function rateLimiter(limit: number, windowMs: number) {
  return function hit(key: string): boolean {
    const now = Date.now();
    const recent = (buckets.get(key) || []).filter(time => now - time < windowMs);
    if (recent.length >= limit) {
      buckets.set(key, recent);
      return true;
    }
    recent.push(now);
    buckets.set(key, recent);
    return false;
  };
}
