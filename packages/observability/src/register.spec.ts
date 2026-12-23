import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const run = promisify(execFile);
const fixture = (name: string): string => fileURLToPath(new URL(`../test/fixtures/${name}.mjs`, import.meta.url));

async function output(name: string, extra: Record<string, string> = {}): Promise<unknown> {
  const { stdout } = await run(process.execPath, [fixture(name)], {
    timeout: 60_000,
    env: {
      PATH: process.env['PATH'] ?? '',
      OTEL__IS_ENABLED: 'true',
      OTEL__SERVICE_NAME: 'register-spec',
      OTEL__OTLP_ENDPOINT: 'http://127.0.0.1:1',
      OTEL__TRACES_SAMPLER: 'always_on',
      OTEL__RESOURCE_DETECTORS: '',
      ...extra,
    },
  });
  return JSON.parse(stdout.trim().split('\n').at(-1) ?? '[]');
}

describe('@archinest/observability/register load order', () => {
  it('installs the loader hook before core or the SDK are resolved', async () => {
    const events = (await output('load-order')) as string[];
    expect(events[0]).toBe('hook');
    expect(events).toContain('@archinest/core');
  }, 90_000);
});

describe('instrumentation of HTTP modules imported before the SDK starts', () => {
  it('traces default, named and core requests with register', async () => {
    await expect(output('preloaded-http')).resolves.toEqual([true, true, true]);
  }, 90_000);

  it('traces them when the SDK is started without register', async () => {
    await expect(output('preloaded-http', { START_WITHOUT_REGISTER: '1' })).resolves.toEqual([true, true, true]);
  }, 90_000);
});
