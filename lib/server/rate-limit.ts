const buckets = new Map<string, number[]>();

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
