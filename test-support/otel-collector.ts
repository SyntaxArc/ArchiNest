import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GenericContainer, Wait } from 'testcontainers';
import { testImage } from '../scripts/test-images.js';
import { acquire, environmentValue } from './environment.js';
import type { Service } from './environment.js';

const collectorConfig = join(resolve(import.meta.dirname, '..'), 'packages/observability/test/collector/collector.yaml');

export interface OtelCollector {
  readonly grpcEndpoint: string;
  readonly httpEndpoint: string;
  readonly outputDirectory: string;
}

async function startCollector(): Promise<Service<OtelCollector>> {
  const outputDirectory = mkdtempSync(join(tmpdir(), 'archinest-otel-'));
  chmodSync(outputDirectory, 0o777);
  try {
    const container = await new GenericContainer(testImage('OTEL_COLLECTOR'))
      .withCommand(['--config=/etc/otelcol/config.yaml'])
      .withCopyFilesToContainer([{ source: collectorConfig, target: '/etc/otelcol/config.yaml' }])
      .withBindMounts([{ source: outputDirectory, target: '/out', mode: 'rw' }])
      .withExposedPorts(4317, 4318)
      .withWaitStrategy(Wait.forLogMessage(/Everything is ready/))
      .withStartupTimeout(60_000)
      .start();
    const host = container.getHost();
    const value = {
      grpcEndpoint: `http://${host}:${container.getMappedPort(4317)}`,
      httpEndpoint: `http://${host}:${container.getMappedPort(4318)}`,
      outputDirectory,
    };
    return {
      value,
      stop: async () => {
        await container.stop();
        rmSync(outputDirectory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    rmSync(outputDirectory, { recursive: true, force: true });
    throw error;
  }
}

export function otelCollector(): Promise<Service<OtelCollector> | undefined> {
  const grpcEndpoint = environmentValue('ARCHINEST_TEST_OTLP_GRPC_ENDPOINT');
  const httpEndpoint = environmentValue('ARCHINEST_TEST_OTLP_HTTP_ENDPOINT');
  const outputDirectory = environmentValue('ARCHINEST_TEST_COLLECTOR_OUTPUT');
  const complete = grpcEndpoint !== undefined && httpEndpoint !== undefined && outputDirectory !== undefined;
  return acquire('otel collector', complete ? { grpcEndpoint, httpEndpoint, outputDirectory } : undefined, startCollector);
}
