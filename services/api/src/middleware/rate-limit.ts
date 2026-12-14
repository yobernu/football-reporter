export interface RateLimiter {
  check(key: string): boolean;
}

/** Fixed-window in-memory rate limiter for auth and sensitive endpoints in V1. */
export function createRateLimiter(options: { maxRequests: number; windowMs: number }): RateLimiter {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key: string): boolean {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + options.windowMs });
        return true;
      }
      if (entry.count >= options.maxRequests) {
        return false;
      }
      entry.count += 1;
      return true;
    },
  };
}
