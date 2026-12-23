import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../.env.test', import.meta.url));

function readTestEnvironment(): Record<string, string> {
  if (!existsSync(file)) return {};
  const entries: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator > 0) entries[trimmed.slice(0, separator)] = trimmed.slice(separator + 1);
  }
  return entries;
}

const testEnvironment = readTestEnvironment();

export type TestImage =
  | 'POSTGRES'
  | 'REDIS'
  | 'REDIS_CLUSTER'
  | 'KEYCLOAK'
  | 'ENVOY'
  | 'OTEL_COLLECTOR'
  | 'MINIO'
  | 'PUSHGATEWAY'
  | 'KAFKA'
  | 'MAILPIT'
  | 'ELASTIC'
  | 'VAULT'
  | 'SCYLLADB'
  | 'MYSQL'
  | 'STARROCKS'
  | 'APM_SERVER'
  | 'TEMPORAL';

export function testImage(name: TestImage): string {
  const key = `${name}__IMAGE`;
  const value = process.env[key] ?? testEnvironment[key];
  if (value === undefined || value === '') throw new Error(`${key} is not set in .env.test`);
  return value;
}

export function applyTestcontainersEnvironment(): void {
  const key = 'TESTCONTAINERS_RYUK_CONTAINER_IMAGE';
  const value = testEnvironment[key];
  if (process.env[key] === undefined && value !== undefined) process.env[key] = value;
}
