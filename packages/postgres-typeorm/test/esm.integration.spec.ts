import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { postgresDatabase } from '../../../test-support/index.js';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./esm/run.mjs', import.meta.url));
const DATABASE = 'archinest_esm';

const database = await postgresDatabase();

afterAll(async () => {
  await database?.stop();
});

async function isolatedUrl(baseUrl: string): Promise<string> {
  const client = new pg.Client({ connectionString: baseUrl });
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [DATABASE]);
    if (existing.rowCount === 0) await client.query(`CREATE DATABASE ${DATABASE}`);
  } finally {
    await client.end();
  }
  const url = new URL(baseUrl);
  url.pathname = `/${DATABASE}`;
  return url.toString();
}

describe.skipIf(database === undefined)('compiled ESM application', () => {
  it('runs the migrations, boots, and reverts them against a real database', async () => {
    const url = await isolatedUrl((database as { value: string }).value);

    const result = await run(process.execPath, [script], {
      env: { ...process.env, ARCHINEST_TEST_DATABASE_URL: url },
      maxBuffer: 16 * 1024 * 1024,
    });

    expect(result.stdout).not.toContain('skipped');
  }, 240_000);
});
