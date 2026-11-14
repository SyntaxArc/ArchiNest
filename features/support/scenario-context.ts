import { Client } from 'pg';

export class ScenarioContext {
  private readonly values = new Map<string, unknown>();

  constructor(private readonly connectionUri: string) {}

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
