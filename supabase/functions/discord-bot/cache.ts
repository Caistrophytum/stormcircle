export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

/** Bounded in-memory sliding window, scoped to one edge runtime instance. */
export class SlidingWindowLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, limit = 5, windowMs = 60_000, now = Date.now()): RateLimitResult {
    const cutoff = now - windowMs;
    if (this.hits.size > 5_000) {
      for (const [entryKey, times] of this.hits) {
        if (!times.some((time) => time > cutoff)) this.hits.delete(entryKey);
      }
    }
    const recent = (this.hits.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length >= limit) {
      this.hits.set(key, recent);
      return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)),
      };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, retryAfter: 0 };
  }
}

interface CacheEntry<T> {
  value: T;
  expires: number;
}

/** Two-minute per-location cache with in-flight request deduplication. */
export class LocationCache<T> {
  private entries = new Map<string, CacheEntry<T>>();
  private pending = new Map<string, Promise<T>>();

  constructor(private readonly ttlMs = 120_000, private readonly maxEntries = 100) {}

  async getOrLoad(location: string, loader: () => Promise<T>, now = Date.now()): Promise<T> {
    const key = location.trim().toLowerCase().replace(/\s+/g, " ");
    const cached = this.entries.get(key);
    if (cached && cached.expires > now) return cached.value;
    if (cached) this.entries.delete(key);

    const running = this.pending.get(key);
    if (running) return running;

    const promise = loader().then((value) => {
      this.entries.set(key, { value, expires: Date.now() + this.ttlMs });
      for (const [entryKey, entry] of this.entries) {
        if (entry.expires <= Date.now()) this.entries.delete(entryKey);
      }
      while (this.entries.size > this.maxEntries) {
        const oldest = this.entries.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        this.entries.delete(oldest);
      }
      return value;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }
}
