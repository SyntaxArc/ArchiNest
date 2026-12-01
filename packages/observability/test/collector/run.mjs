import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const image = process.env.ARCHINEST_TEST_COLLECTOR_IMAGE ?? 'otel/opentelemetry-collector-contrib:latest';
const config = fileURLToPath(new URL('./collector.yaml', import.meta.url));
const output = mkdtempSync(join(tmpdir(), 'archinest-otel-'));
chmodSync(output, 0o777);
const name = `archinest-otel-${process.pid}`;

function docker(args, options = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', ...options });
}

let status = 1;
try {
  const started = docker([
    'run', '-d', '--rm', '--name', name,
    '-p', '127.0.0.1:14317:4317', '-p', '127.0.0.1:14318:4318',
    '-v', `${config}:/etc/otelcol/config.yaml:ro`,
    '-v', `${output}:/out`,
    image, '--config=/etc/otelcol/config.yaml',
  ]);
  if (started.status !== 0) throw new Error(started.stderr);
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const result = spawnSync('npx', ['vitest', 'run', 'packages/observability/test/collector.integration.spec.ts'], {
    stdio: 'inherit',
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    env: {
      ...process.env,
      ARCHINEST_TEST_OTLP_GRPC_ENDPOINT: 'http://127.0.0.1:14317',
      ARCHINEST_TEST_OTLP_HTTP_ENDPOINT: 'http://127.0.0.1:14318',
      ARCHINEST_TEST_COLLECTOR_OUTPUT: output,
    },
  });
  status = result.status ?? 1;
} finally {
  docker(['stop', name]);
  rmSync(output, { recursive: true, force: true });
}
process.exit(status);
