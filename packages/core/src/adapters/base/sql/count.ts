export interface CountCacheOptions {
  maxSize?: number;
  ttlSeconds?: number;
}

export interface SearchTotal {
  totalCount: number;
  estimated: boolean;
}

interface CachedTotal {
  total: SearchTotal;
  expiresAt: number;
}

export class CountCache {
  private readonly entries = new Map<string, CachedTotal>();
  private readonly maxSize: number;
  private readonly ttlMs: number;

  constructor(options: CountCacheOptions = {}) {
    this.maxSize = options.maxSize ?? 1000;
    this.ttlMs = (options.ttlSeconds ?? 60) * 1000;
  }

  async total(key: string, count: () => Promise<SearchTotal>): Promise<SearchTotal> {
    const cached = this.entries.get(key);
    this.entries.delete(key);
    if (cached !== undefined && cached.expiresAt > performance.now()) {
      this.entries.set(key, cached);
      return cached.total;
    }
    const total = await count();
    this.entries.set(key, { total, expiresAt: performance.now() + this.ttlMs });
    const oldest = this.entries.keys().next().value;
    if (this.entries.size > this.maxSize && oldest !== undefined) this.entries.delete(oldest);
    return total;
  }
}

export interface CountStrategy {
  exact: () => Promise<number>;
  bounded: (limit: number) => Promise<number>;
  estimate?: () => Promise<number | null>;
}

export async function countRows(strategy: CountStrategy, threshold: number | undefined): Promise<SearchTotal> {
  if (threshold === undefined) return { totalCount: await strategy.exact(), estimated: false };
  const bounded = await strategy.bounded(threshold + 1);
  if (bounded <= threshold) return { totalCount: bounded, estimated: false };
  const estimate = (await strategy.estimate?.()) ?? null;
  if (estimate !== null) return { totalCount: Math.max(estimate, bounded), estimated: true };
  return { totalCount: await strategy.exact(), estimated: false };
}

export function parsePlanRows(plan: unknown): number | null {
  const document: unknown = typeof plan === 'string' ? JSON.parse(plan) : plan;
  if (!Array.isArray(document)) return null;
  const rows = (document[0] as { Plan?: { 'Plan Rows'?: unknown } } | undefined)?.Plan?.['Plan Rows'];
  return typeof rows === 'number' ? Math.trunc(rows) : null;
}
