/** Fixed-window, in-memory rate limiter. Suitable for a single server process. */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private nextSweep = 0;

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Records a hit. Returns 0 if allowed, otherwise the seconds to wait. */
  hit(key: string): number {
    const time = this.now();
    this.sweep(time);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= time) {
      this.hits.set(key, { count: 1, resetAt: time + this.windowMs });
      return 0;
    }
    entry.count += 1;
    return entry.count > this.limit ? Math.ceil((entry.resetAt - time) / 1000) : 0;
  }

  private sweep(time: number): void {
    if (time < this.nextSweep) return;
    this.nextSweep = time + this.windowMs;
    for (const [key, entry] of this.hits) {
      if (entry.resetAt <= time) this.hits.delete(key);
    }
  }
}
