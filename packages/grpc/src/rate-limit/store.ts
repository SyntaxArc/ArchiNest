export interface IncrementOptions {
  byInt?: number;
  lBound?: number;
  uBound?: number;
  saturate?: boolean;
  px?: number;
  enx?: boolean;
}

export interface RateLimitStore {
  increx(name: string, options?: IncrementOptions): Promise<[value: number, applied: number]>;
  pttl(name: string): Promise<number>;
}

export interface RedisCounters {
  strings: Pick<RateLimitStore, 'increx'>;
  keys: Pick<RateLimitStore, 'pttl'>;
}

export function redisRateLimitStore(redis: RedisCounters): RateLimitStore {
  return {
    increx: (name, options) => redis.strings.increx(name, options),
    pttl: (name) => redis.keys.pttl(name),
  };
}

interface Counter {
  value: number;
  expiresAt: number | undefined;
}

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly counters = new Map<string, Counter>();
  private sweepAt = 0;

  constructor(private readonly now: () => number = () => performance.now()) {}

  async increx(name: string, options: IncrementOptions = {}): Promise<[number, number]> {
    const now = this.now();
    this.sweep(now);
    const existing = this.live(name, now);
    const value = existing?.value ?? 0;
    let next = value + (options.byInt ?? 1);
    if (options.uBound !== undefined && next > options.uBound) next = options.saturate === true ? options.uBound : value;
    if (options.lBound !== undefined && next < options.lBound) next = options.saturate === true ? options.lBound : value;
    const applied = next - value;
    if (existing === undefined && applied === 0) return [value, 0];
    let expiresAt = existing?.expiresAt;
    if (options.px !== undefined && (options.enx !== true || expiresAt === undefined)) expiresAt = now + options.px;
    this.counters.set(name, { value: next, expiresAt });
    return [next, applied];
  }

  async pttl(name: string): Promise<number> {
    const now = this.now();
    const counter = this.live(name, now);
    if (counter === undefined) return -2;
    return counter.expiresAt === undefined ? -1 : Math.ceil(counter.expiresAt - now);
  }

  private live(name: string, now: number): Counter | undefined {
    const counter = this.counters.get(name);
    if (counter?.expiresAt === undefined || counter.expiresAt > now) return counter;
    this.counters.delete(name);
    return undefined;
  }

  private sweep(now: number): void {
    if (now < this.sweepAt) return;
    this.sweepAt = now + 1000;
    for (const name of this.counters.keys()) this.live(name, now);
  }
}
