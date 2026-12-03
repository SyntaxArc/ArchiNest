import { execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';
import { GenericContainer, Wait } from 'testcontainers';
import { testImage } from '../scripts/test-images.js';
import { acquire, dockerAvailable, environmentValue } from './environment.js';
import type { Service } from './environment.js';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
const fixtures = join(root, 'packages/postgres-prisma/test/fixtures');
const prismaCli = join(root, 'node_modules/prisma/build/index.js');
const prismaConfig = join(fixtures, 'prisma.config.ts');
const prismaSchema = join(fixtures, 'schema.prisma');
const generatedClient = join(fixtures, 'generated/client.ts');
const credentials = 'postgres:postgres';

async function startPostgres(): Promise<Service<string>> {
  const container = await new GenericContainer(testImage('POSTGRES'))
    .withEnvironment({ POSTGRES_USER: 'postgres', POSTGRES_PASSWORD: 'postgres', POSTGRES_DB: 'postgres' })
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .withStartupTimeout(120_000)
    .start();
  const url = `postgresql://${credentials}@${container.getHost()}:${container.getMappedPort(5432)}/postgres`;
  return {
    value: url,
    stop: async () => {
      await container.stop();
    },
  };
}

export function postgresDatabase(): Promise<Service<string> | undefined> {
  return acquire('postgres', environmentValue('ARCHINEST_TEST_DATABASE_URL'), startPostgres);
}

async function generateClient(): Promise<void> {
  const fresh = existsSync(generatedClient) && statSync(generatedClient).mtimeMs >= statSync(prismaSchema).mtimeMs;
  if (fresh) return;
  await run(process.execPath, [prismaCli, 'generate', '--config', prismaConfig], { cwd: root });
}

async function applySchema(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const existing = await client.query(`SELECT to_regclass('public."Item"') AS item`);
    if (existing.rows[0]?.item !== null) return;
    const diff = await run(
      process.execPath,
      [prismaCli, 'migrate', 'diff', '--config', prismaConfig, '--from-empty', '--to-schema', prismaSchema, '--script'],
      { cwd: root },
    );
    await client.query(diff.stdout);
  } finally {
    await client.end();
  }
}

export async function prismaDatabase(): Promise<Service<string> | undefined> {
  if (environmentValue('ARCHINEST_TEST_DATABASE_URL') === undefined && !(await dockerAvailable())) {
    return postgresDatabase();
  }
  await generateClient();
  const database = await postgresDatabase();
  if (database === undefined) return undefined;
  try {
    await applySchema(database.value);
  } catch (error) {
    await database.stop();
    throw error;
  }
  return database;
}
