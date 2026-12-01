import { Client } from 'pg';
import type { RedisPort } from '@archinest/redis';

export class ScenarioContext {
  private readonly values = new Map<string, unknown>();

  constructor(
    private readonly connectionUri: string,
    private readonly redis: RedisPort,
  ) {}

  set<T>(key: string, value: T): T {
    this.values.set(key, value);
    return value;
  }

  get<T>(key: string): T {
    if (!this.values.has(key)) throw new Error(`Scenario value "${key}" was never stored`);
    return this.values.get(key) as T;
  }

  async cleanup(): Promise<void> {
    this.values.clear();
    await this.redis.flushDb();
    const client = new Client({ connectionString: this.connectionUri });
    await client.connect();
    try {
      await client.query('TRUNCATE TABLE orders, users CASCADE');
    } finally {
      await client.end();
    }
  }

  async query<T extends object>(sql: string, parameters: unknown[] = []): Promise<T[]> {
    const client = new Client({ connectionString: this.connectionUri });
    await client.connect();
    try {
      return (await client.query<T>(sql, parameters)).rows;
    } finally {
      await client.end();
    }
  }
}
