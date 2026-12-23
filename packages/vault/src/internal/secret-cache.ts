type Secret = Record<string, unknown>;

interface Entry {
  secret: Secret;
  expiresAt: number;
}

const MAX_ENTRIES = 100;

export class SecretCache {
  private readonly entries = new Map<string, Entry>();
  private generation = 0;

  constructor(private readonly ttlSeconds: number) {}

  async through(key: string, load: () => Promise<Secret>): Promise<Secret> {
    if (!(this.ttlSeconds > 0)) return load();
    const entry = this.entries.get(key);
    if (entry !== undefined && entry.expiresAt > Date.now()) return structuredClone(entry.secret);
    const generation = this.generation;
    const secret = await load();
    if (generation === this.generation) this.store(key, secret);
    return structuredClone(secret);
  }

  clear(): void {
    this.generation += 1;
    this.entries.clear();
  }

  private store(key: string, secret: Secret): void {
    this.entries.delete(key);
    this.entries.set(key, { secret, expiresAt: Date.now() + this.ttlSeconds * 1000 });
    const oldest = this.entries.keys().next().value;
    if (this.entries.size > MAX_ENTRIES && oldest !== undefined) this.entries.delete(oldest);
  }
}
