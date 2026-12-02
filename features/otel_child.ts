import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { collectorEndpoint } from './otel_collector.js';
import { uniqueName } from './test_helpers.js';
import { OtlpProtocol } from '@archinest/core';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '..');

export const FIXTURES = {
  http: resolve(root, 'packages/observability/test/fixtures/app.mjs'),
  nest: resolve(root, 'packages/observability/test/fixtures/nest-app.mjs'),
  propagation: resolve(root, 'features/otel_apps/nest_propagation_app.mjs'),
} as const;

export interface ChildRun {
  service: string;
  stdout: string;
}

export async function runFixture(
  fixture: keyof typeof FIXTURES,
  environment: Record<string, string>,
  options: { service?: string; enabled?: boolean } = {},
): Promise<ChildRun> {
  const service = options.service ?? uniqueName('archinest-child');
  const enabled = options.enabled ?? true;
  const { stdout } = await run(process.execPath, [FIXTURES[fixture]], {
    cwd: root,
    timeout: 90_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      OTEL__IS_ENABLED: String(enabled),
      OTEL__SERVICE_NAME: service,
      OTEL__PROTOCOL: 'http/json',
      OTEL__OTLP_ENDPOINT: collectorEndpoint(OtlpProtocol.HttpJson),
      OTEL__TRACES_SAMPLER: 'always_on',
      OTEL__RESOURCE_DETECTORS: '',
      ...environment,
    },
  });
  return { service, stdout };
}
