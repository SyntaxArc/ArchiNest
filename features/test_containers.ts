import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { Consumer, Producer } from '@platformatic/kafka';
import { GenericContainer, Wait } from 'testcontainers';
import type { StartedTestContainer } from 'testcontainers';
import pg from 'pg';
import { applyTestcontainersEnvironment, testImage } from '../scripts/test-images.js';
import { generateServerCertificate } from '../test-support/certificates.js';
import { freePort } from '../test-support/free-port.js';
import type { CertificateAuthority } from '../test-support/certificates.js';
import { createConnection } from 'mysql2/promise';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { eventually } from './test_helpers.js';

const run = promisify(execFile);
const repositoryRoot = resolve(import.meta.dirname, '..');
const prismaConfig = join(repositoryRoot, 'packages/postgres-prisma/test/fixtures/prisma.config.ts');
const prismaSchema = join(repositoryRoot, 'packages/postgres-prisma/test/fixtures/schema.prisma');
const realmFile = join(repositoryRoot, 'packages/keycloak/test/fixtures/realm.json');
const envoyConfig = join(repositoryRoot, 'packages/keycloak/test/fixtures/envoy.yaml');
const collectorConfig = join(repositoryRoot, 'packages/observability/test/collector/collector.yaml');

const START_ATTEMPTS = 3;

export const TAG_TO_CONTAINER: Readonly<Record<string, string>> = {
  'needs-postgres': 'postgres',
  'needs-redis': 'redis',
  'needs-redis-cluster': 'redis-cluster',
  'needs-keycloak': 'keycloak',
  'needs-envoy': 'envoy',
  'needs-otel-collector': 'otel-collector',
  'needs-minio': 'minio',
  'needs-pushgateway': 'pushgateway',
  'needs-kafka': 'kafka',
  'needs-elasticsearch': 'elasticsearch',
  'needs-temporal': 'temporal',
  'needs-mailpit': 'mailpit',
  'needs-mailpit-plain': 'mailpit-plain',
  'needs-vault': 'vault',
  'needs-scylladb': 'scylladb',
  'needs-mysql': 'mysql',
  'needs-starrocks': 'starrocks',
  'needs-apm-server': 'apm-server',
  'needs-apm-collector': 'otel-collector-apm',
};

export interface TestContainer {
  start(): Promise<void>;
  stop(): Promise<void>;
}

applyTestcontainersEnvironment();

export class PostgresTestContainer implements TestContainer {
  static readonly user = 'postgres';
  static readonly password = 'postgres';
  private started?: StartedTestContainer;
  private readonly prepared = new Set<string>();

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('POSTGRES'))
      .withEnvironment({ POSTGRES_USER: PostgresTestContainer.user, POSTGRES_PASSWORD: PostgresTestContainer.password, POSTGRES_DB: 'postgres' })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
      .withStartupTimeout(120_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
    this.prepared.clear();
  }

  databaseUrl(database: string): string {
    const container = this.running();
    const credentials = `${PostgresTestContainer.user}:${PostgresTestContainer.password}`;
    return `postgresql://${credentials}@${container.getHost()}:${container.getMappedPort(5432)}/${database}`;
  }

  async ensureDatabase(database: string): Promise<string> {
    if (!this.prepared.has(`db:${database}`)) {
      const client = new pg.Client({ connectionString: this.databaseUrl('postgres') });
      await client.connect();
      try {
        const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
        if (existing.rowCount === 0) await client.query(`CREATE DATABASE "${database}"`);
      } finally {
        await client.end();
      }
      this.prepared.add(`db:${database}`);
    }
    return this.databaseUrl(database);
  }

  async preparePrismaDatabase(database = 'archinest_prisma'): Promise<string> {
    const url = await this.ensureDatabase(database);
    if (!this.prepared.has(`prisma:${database}`)) {
      const prisma = join(repositoryRoot, 'node_modules/.bin/prisma');
      const script = await run(
        prisma,
        ['migrate', 'diff', '--config', prismaConfig, '--from-empty', '--to-schema', prismaSchema, '--script'],
        { cwd: repositoryRoot },
      );
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      try {
        await client.query(script.stdout);
      } finally {
        await client.end();
      }
      this.prepared.add(`prisma:${database}`);
    }
    return url;
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the postgres test container is not running');
    return this.started;
  }
}

export class RedisTestContainer implements TestContainer {
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('REDIS'))
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .withStartupTimeout(60_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get host(): string {
    return this.running().getHost();
  }

  get port(): number {
    return this.running().getMappedPort(6379);
  }

  url(database = 0): string {
    return `redis://${this.host}:${this.port}/${database}`;
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the redis test container is not running');
    return this.started;
  }
}

const CLUSTER_NODES = 6;

function probePort(port: number): Promise<boolean> {
  return new Promise((resolvePort) => {
    const server = createServer();
    server.once('error', () => resolvePort(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolvePort(true)));
  });
}

async function freeClusterPorts(): Promise<number[]> {
  const ports: number[] = [];
  let candidate = 20000 + Math.floor(Math.random() * 20000);
  while (ports.length < CLUSTER_NODES) {
    candidate += 1;
    const free = (await probePort(candidate)) && (await probePort(candidate + 10000));
    if (free && !ports.includes(candidate)) ports.push(candidate);
  }
  return ports;
}

export class RedisClusterTestContainer implements TestContainer {
  private started?: StartedTestContainer;
  private ports: number[] = [];

  async start(): Promise<void> {
    this.ports = await freeClusterPorts();
    const addresses = this.ports.map((port) => `127.0.0.1:${port}`).join(' ');
    const script = [
      `for p in ${this.ports.join(' ')}; do`,
      'mkdir -p /data/$p && cd /data/$p',
      'docker-entrypoint.sh redis-server --bind 127.0.0.1 --port $p --cluster-enabled yes --cluster-bus-port-protected-mode no --cluster-config-file nodes.conf --cluster-node-timeout 5000 --cluster-announce-ip 127.0.0.1 --appendonly no --save "" >/data/$p.log 2>&1 &',
      'done',
      `for p in ${this.ports.join(' ')}; do n=0; until redis-cli -p $p ping 2>/dev/null | grep -q PONG; do n=$((n+1)); if [ $n -gt 120 ]; then echo "node $p did not start"; tail -n 20 /data/$p.log; exit 1; fi; sleep 0.5; done; done`,
      `redis-cli --cluster create ${addresses} --cluster-replicas 1 --cluster-yes >/data/create.log 2>&1 || { tail -n 20 /data/create.log; exit 1; }`,
      `until redis-cli -p ${this.ports[0]} cluster info | grep -q cluster_state:ok; do sleep 0.5; done`,
      `until [ "$(redis-cli -p ${this.ports[0]} cluster nodes | grep -c slave)" = 3 ]; do sleep 0.5; done`,
      'echo ARCHINEST_CLUSTER_READY',
      'exec tail -f /dev/null',
    ].join('\n');
    const output: string[] = [];
    try {
      this.started = await new GenericContainer(testImage('REDIS_CLUSTER'))
        .withNetworkMode('host')
        .withEntrypoint(['sh', '-c', script])
        .withLogConsumer((stream) => stream.on('data', (chunk) => output.push(String(chunk))))
        .withWaitStrategy(Wait.forLogMessage(/ARCHINEST_CLUSTER_READY/))
        .withStartupTimeout(180_000)
        .start();
    } catch (error) {
      throw new Error(`the redis cluster container did not start: ${output.join('').slice(-2000)}`, { cause: error });
    }
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
    this.ports = [];
  }

  get nodes(): string[] {
    if (this.started === undefined) throw new Error('the redis cluster test container is not running');
    return this.ports.map((port) => `127.0.0.1:${port}`);
  }
}

export class KeycloakTestContainer implements TestContainer {
  static readonly realm = 'archinest';
  static readonly adminUser = 'admin';
  static readonly adminPassword = 'admin';
  static readonly publicUrl = 'https://sso.test.local';
  static readonly adminUrl = 'https://sso-admin.test.local';
  private started?: StartedTestContainer;

  static issuerOf(realm: string): string {
    const base = realm === 'master' ? KeycloakTestContainer.adminUrl : KeycloakTestContainer.publicUrl;
    return `${base}/realms/${realm}`;
  }

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('KEYCLOAK'))
      .withEnvironment({
        KC_BOOTSTRAP_ADMIN_USERNAME: KeycloakTestContainer.adminUser,
        KC_BOOTSTRAP_ADMIN_PASSWORD: KeycloakTestContainer.adminPassword,
        KC_HOSTNAME: KeycloakTestContainer.publicUrl,
        KC_HOSTNAME_ADMIN: KeycloakTestContainer.adminUrl,
        KC_HOSTNAME_BACKCHANNEL_DYNAMIC: 'true',
        KC_PROXY_HEADERS: 'xforwarded',
      })
      .withCommand(['start-dev', '--import-realm', '--http-enabled=true', '--features=organization,authzen'])
      .withCopyFilesToContainer([{ source: realmFile, target: '/opt/keycloak/data/import/realm.json' }])
      .withExposedPorts(8080)
      .withWaitStrategy(Wait.forHttp(`/realms/${KeycloakTestContainer.realm}/.well-known/openid-configuration`, 8080).forStatusCode(200))
      .withStartupTimeout(240_000)
      .start();
    await this.serveMasterRealmOnTheAdminHost();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get serverUrl(): string {
    if (this.started === undefined) throw new Error('the keycloak test container is not running');
    return `http://${this.started.getHost()}:${this.started.getMappedPort(8080)}`;
  }

  get port(): number {
    if (this.started === undefined) throw new Error('the keycloak test container is not running');
    return this.started.getMappedPort(8080);
  }

  private async serveMasterRealmOnTheAdminHost(): Promise<void> {
    const grant = new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: KeycloakTestContainer.adminUser,
      password: KeycloakTestContainer.adminPassword,
    });
    const issued = await fetch(`${this.serverUrl}/realms/master/protocol/openid-connect/token`, { method: 'POST', body: grant });
    const token = ((await issued.json()) as { access_token?: string }).access_token ?? '';
    const updated = await fetch(`${this.serverUrl}/admin/realms/master`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ attributes: { frontendUrl: KeycloakTestContainer.adminUrl } }),
    });
    if (!updated.ok) throw new Error(`the master realm frontend url was not set: ${updated.status}`);
  }
}

export class EnvoyTestContainer implements TestContainer {
  private started?: StartedTestContainer;

  constructor(private readonly upstreamPort: () => Promise<number>) {}

  async start(): Promise<void> {
    const config = readFileSync(envoyConfig, 'utf8')
      .replace('PUBLIC_HOST', new URL(KeycloakTestContainer.publicUrl).host)
      .replace('ADMIN_HOST', new URL(KeycloakTestContainer.adminUrl).host)
      .replace('KEYCLOAK_PORT', String(await this.upstreamPort()));
    this.started = await new GenericContainer(testImage('ENVOY'))
      .withCopyContentToContainer([{ content: config, target: '/etc/envoy/envoy.yaml', mode: 0o644 }])
      .withExtraHosts([{ host: 'host.docker.internal', ipAddress: 'host-gateway' }])
      .withExposedPorts(8080, 8081)
      .withWaitStrategy(
        Wait.forAll([Wait.forLogMessage(/starting main dispatch loop/), Wait.forHttp('/realms/master', 8081).forStatusCode(200)]),
      )
      .withStartupTimeout(120_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get url(): string {
    return this.mapped(8080);
  }

  get passthroughUrl(): string {
    return this.mapped(8081);
  }

  private mapped(port: number): string {
    if (this.started === undefined) throw new Error('the envoy test container is not running');
    return `http://${this.started.getHost()}:${this.started.getMappedPort(port)}`;
  }
}

export type CollectorSignal = 'traces' | 'metrics' | 'logs';

export class OtelCollectorTestContainer implements TestContainer {
  private started?: StartedTestContainer;
  private outputDirectory?: string;
  private marks = new Map<CollectorSignal, number>();

  async start(): Promise<void> {
    this.outputDirectory = mkdtempSync(join(tmpdir(), 'archinest-otel-'));
    chmodSync(this.outputDirectory, 0o777);
    this.started = await new GenericContainer(testImage('OTEL_COLLECTOR'))
      .withCommand(['--config=/etc/otelcol/config.yaml'])
      .withCopyContentToContainer([{ content: await this.configuration(), target: '/etc/otelcol/config.yaml' }])
      .withExtraHosts([{ host: 'host.docker.internal', ipAddress: 'host-gateway' }])
      .withBindMounts([{ source: this.outputDirectory, target: '/out', mode: 'rw' }])
      .withExposedPorts(4317, 4318)
      .withWaitStrategy(Wait.forLogMessage(/Everything is ready/))
      .withStartupTimeout(60_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
    if (this.outputDirectory !== undefined) rmSync(this.outputDirectory, { recursive: true, force: true });
    this.outputDirectory = undefined;
    this.marks.clear();
  }

  protected configuration(): Promise<string> {
    return Promise.resolve(readFileSync(collectorConfig, 'utf8'));
  }

  get grpcEndpoint(): string {
    return `http://${this.running().getHost()}:${this.running().getMappedPort(4317)}`;
  }

  get httpEndpoint(): string {
    return `http://${this.running().getHost()}:${this.running().getMappedPort(4318)}`;
  }

  mark(): void {
    for (const signal of ['traces', 'metrics', 'logs'] as const) this.marks.set(signal, this.readLines(signal).length);
  }

  readSignal(signal: CollectorSignal): Record<string, unknown>[] {
    return this.readLines(signal).slice(this.marks.get(signal) ?? 0).map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  private readLines(signal: CollectorSignal): string[] {
    const file = join(this.outputDirectory ?? '', `${signal}.jsonl`);
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() !== '');
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the otel collector test container is not running');
    return this.started;
  }
}

const APM_SERVER_CONFIG = (elasticsearch: string): string => `apm-server:
  host: "0.0.0.0:8200"
  auth.anonymous.enabled: true
  data_streams.wait_for_integration: false
output.elasticsearch:
  hosts: ["${elasticsearch}"]
  flush_interval: 100ms
`;

export class ApmServerTestContainer implements TestContainer {
  private elasticsearch?: StartedTestContainer;
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.elasticsearch = await new GenericContainer(testImage('ELASTIC'))
      .withEnvironment({
        'discovery.type': 'single-node',
        'xpack.security.enabled': 'false',
        'xpack.ml.enabled': 'false',
        'cluster.routing.allocation.disk.threshold_enabled': 'false',
        ES_JAVA_OPTS: '-Xms512m -Xmx512m',
      })
      .withExposedPorts(9200)
      .withWaitStrategy(Wait.forHttp('/_cluster/health?wait_for_status=yellow&timeout=1s', 9200).forStatusCode(200))
      .withStartupTimeout(180_000)
      .start();
    const elasticsearch = `http://host.docker.internal:${this.elasticsearch.getMappedPort(9200)}`;
    this.started = await new GenericContainer(testImage('APM_SERVER'))
      .withCopyContentToContainer([
        { content: APM_SERVER_CONFIG(elasticsearch), target: '/usr/share/apm-server/apm-server.yml', mode: 0o644 },
      ])
      .withExtraHosts([{ host: 'host.docker.internal', ipAddress: 'host-gateway' }])
      .withResourcesQuota({ memory: 0.25 })
      .withExposedPorts(8200)
      .withWaitStrategy(Wait.forLogMessage(/no longer blocking ingestion/))
      .withStartupTimeout(120_000)
      .start();
    await this.warmUp();
  }

  private async warmUp(): Promise<void> {
    const captured = new InMemorySpanExporter();
    const resource = resourceFromAttributes({ 'service.name': 'apm-warm-up' });
    const provider = new TracerProvider({ resource, spanProcessors: [new SimpleSpanProcessor({ exporter: captured })] });
    const exporter = new OTLPTraceExporter({ url: this.endpoint, timeoutMillis: 5000 });
    const query = { size: 0, query: { term: { 'service.name': 'apm-warm-up' } } };
    try {
      await eventually(
        async () => {
          captured.reset();
          provider.getTracer('warm-up').startSpan('warm-up').end();
          await new Promise<void>((resolveExport, reject) => {
            exporter.export(captured.getFinishedSpans(), ({ error }) => (error === undefined ? resolveExport() : reject(error)));
          });
          await fetch(`${this.elasticsearchUrl}/traces-apm*/_refresh`, { method: 'POST' });
          const response = await fetch(`${this.elasticsearchUrl}/traces-apm*/_search`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(query),
          });
          if (!response.ok) throw new Error(`the search answered with ${response.status}: ${(await response.text()).slice(0, 300)}`);
          const { hits } = (await response.json()) as { hits: { total: { value: number } } };
          return hits.total.value > 0 ? true : undefined;
        },
        { timeoutMs: 60_000, intervalMs: 500, description: 'the APM server storing its first event' },
      );
    } finally {
      await exporter.shutdown();
      await provider.shutdown();
    }
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    await this.elasticsearch?.stop();
    this.started = undefined;
    this.elasticsearch = undefined;
  }

  get endpoint(): string {
    return `http://${this.running().getHost()}:${this.port}`;
  }

  get port(): number {
    return this.running().getMappedPort(8200);
  }

  get elasticsearchUrl(): string {
    if (this.elasticsearch === undefined) throw new Error('the apm server test container is not running');
    return `http://${this.elasticsearch.getHost()}:${this.elasticsearch.getMappedPort(9200)}`;
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the apm server test container is not running');
    return this.started;
  }
}

export class ApmCollectorTestContainer extends OtelCollectorTestContainer {
  protected override async configuration(): Promise<string> {
    await ContainerManager.startContainers(['apm-server']);
    const port = ContainerManager.get('apm-server').port;
    const exporter = `exporters:\n  otlp/apm:\n    endpoint: host.docker.internal:${port}\n    tls:\n      insecure: true\n`;
    return (await super.configuration())
      .replace('exporters:\n', exporter)
      .replace('[file/traces]', '[file/traces, otlp/apm]')
      .replace('[file/metrics]', '[file/metrics, otlp/apm]')
      .replace('[file/logs]', '[file/logs, otlp/apm]');
  }
}

export class MinioTestContainer implements TestContainer {
  static readonly accessKey = 'test_access_key';
  static readonly secretKey = 'test_secret_key';
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('MINIO'))
      .withEnvironment({ MINIO_ROOT_USER: MinioTestContainer.accessKey, MINIO_ROOT_PASSWORD: MinioTestContainer.secretKey })
      .withCommand(['server', '/data'])
      .withExposedPorts(9000)
      .withWaitStrategy(Wait.forHttp('/minio/health/live', 9000).forStatusCode(200))
      .withStartupTimeout(120_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get endpoint(): string {
    if (this.started === undefined) throw new Error('the minio test container is not running');
    return `${this.started.getHost()}:${this.started.getMappedPort(9000)}`;
  }
}

export interface PushgatewayGroup {
  labels: Record<string, string>;
  last_push_successful: boolean;
  [metric: string]: unknown;
}

export class PushgatewayTestContainer implements TestContainer {
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('PUSHGATEWAY'))
      .withCommand(['--web.enable-admin-api'])
      .withExposedPorts(9091)
      .withWaitStrategy(Wait.forHttp('/-/ready', 9091).forStatusCode(200))
      .withStartupTimeout(60_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get url(): string {
    if (this.started === undefined) throw new Error('the pushgateway test container is not running');
    return `http://${this.started.getHost()}:${this.started.getMappedPort(9091)}`;
  }

  async groups(): Promise<PushgatewayGroup[]> {
    const response = await fetch(`${this.url}/api/v1/metrics`);
    return ((await response.json()) as { data: PushgatewayGroup[] }).data;
  }

  async clear(): Promise<void> {
    await fetch(`${this.url}/api/v1/admin/wipe`, { method: 'PUT' });
  }
}

export class KafkaTestContainer implements TestContainer {
  private started?: StartedTestContainer;
  private port = 0;

  async start(): Promise<void> {
    this.port = await freePort();
    this.started = await new GenericContainer(testImage('KAFKA'))
      .withEnvironment({
        KAFKA_NODE_ID: '1',
        KAFKA_PROCESS_ROLES: 'broker,controller',
        KAFKA_LISTENERS: `PLAINTEXT://0.0.0.0:${this.port},CONTROLLER://0.0.0.0:9093`,
        KAFKA_ADVERTISED_LISTENERS: `PLAINTEXT://127.0.0.1:${this.port}`,
        KAFKA_CONTROLLER_LISTENER_NAMES: 'CONTROLLER',
        KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: 'PLAINTEXT:PLAINTEXT,CONTROLLER:PLAINTEXT',
        KAFKA_CONTROLLER_QUORUM_VOTERS: '1@localhost:9093',
        KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: '1',
        KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: '1',
        KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: '1',
        KAFKA_LOG_DIRS: '/var/lib/kafka/data',
        KAFKA_AUTO_CREATE_TOPICS_ENABLE: 'true',
      })
      .withExposedPorts({ container: this.port, host: this.port })
      .withWaitStrategy(Wait.forLogMessage(/Kafka Server started/))
      .withStartupTimeout(120_000)
      .start();
    await waitForKafkaCoordinators(`127.0.0.1:${this.port}`);
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get bootstrapServer(): string {
    if (this.started === undefined) throw new Error('the kafka test container is not running');
    return `127.0.0.1:${this.port}`;
  }
}

async function waitForKafkaCoordinators(broker: string): Promise<void> {
  const options = { clientId: 'readiness', bootstrapBrokers: [broker], retries: 0 };
  const deadline = Date.now() + 60_000;
  for (;;) {
    const producer = new Producer({ ...options, idempotent: true, transactionalId: 'readiness' });
    const consumer = new Consumer({ ...options, groupId: 'readiness' });
    try {
      const transaction = await producer.beginTransaction();
      await transaction.cancel();
      await consumer.joinGroup({});
      return;
    } catch (error) {
      if (Date.now() >= deadline) throw new Error('the kafka coordinators did not become ready', { cause: error });
      await sleep(250);
    } finally {
      await consumer.close(true);
      await producer.close(true);
    }
  }
}

export class MailpitTestContainer implements TestContainer {
  static readonly username = 'mailer@example.com';
  static readonly password = 's3cret';
  private started?: StartedTestContainer;
  private certificates?: CertificateAuthority;

  constructor(private readonly withTls = true) {}

  async start(): Promise<void> {
    let container = new GenericContainer(testImage('MAILPIT'))
      .withExposedPorts(1025, 8025)
      .withEnvironment({ MP_SMTP_DISABLE_RDNS: 'true', MP_DISABLE_VERSION_CHECK: 'true' });
    if (this.withTls) {
      this.certificates = generateServerCertificate();
      container = container
        .withCopyFilesToContainer(
          ['cert.pem', 'key.pem'].map((name) => ({
            source: join(this.certificates?.directory ?? '', name),
            target: `/certs/${name}`,
            mode: 0o644,
          })),
        )
        .withEnvironment({
          MP_SMTP_DISABLE_RDNS: 'true',
          MP_DISABLE_VERSION_CHECK: 'true',
          MP_SMTP_AUTH: `${MailpitTestContainer.username}:${MailpitTestContainer.password}`,
          MP_SMTP_TLS_CERT: '/certs/cert.pem',
          MP_SMTP_TLS_KEY: '/certs/key.pem',
        });
    }
    this.started = await container
      .withWaitStrategy(
        Wait.forAll([Wait.forLogMessage(/\[http\] accessible via/), Wait.forLogMessage(/\[smtpd\] starting on/)]),
      )
      .withStartupTimeout(60_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.certificates?.remove();
    this.started = undefined;
    this.certificates = undefined;
  }

  get host(): string {
    const host = this.running().getHost();
    return host === 'localhost' ? '127.0.0.1' : host;
  }

  get smtpPort(): number {
    return this.running().getMappedPort(1025);
  }

  get apiUrl(): string {
    return `http://${this.host}:${this.running().getMappedPort(8025)}`;
  }

  get caFile(): string {
    return this.certificates === undefined ? '' : join(this.certificates.directory, 'cert.pem');
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the mailpit test container is not running');
    return this.started;
  }
}

export class ElasticsearchTestContainer implements TestContainer {
  static readonly username = 'elastic';
  static readonly password = 'test_password';
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('ELASTIC'))
      .withEnvironment({
        'discovery.type': 'single-node',
        'xpack.security.enabled': 'true',
        'xpack.security.http.ssl.enabled': 'false',
        'xpack.ml.enabled': 'false',
        'cluster.routing.allocation.disk.threshold_enabled': 'false',
        ELASTIC_PASSWORD: ElasticsearchTestContainer.password,
        ES_JAVA_OPTS: '-Xms512m -Xmx512m',
      })
      .withExposedPorts(9200)
      .withWaitStrategy(
        Wait.forHttp('/_cluster/health?wait_for_status=yellow&timeout=1s', 9200)
          .withBasicCredentials(ElasticsearchTestContainer.username, ElasticsearchTestContainer.password)
          .forStatusCode(200),
      )
      .withStartupTimeout(180_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get url(): string {
    if (this.started === undefined) throw new Error('the elasticsearch test container is not running');
    return `http://${this.started.getHost()}:${this.started.getMappedPort(9200)}`;
  }
}

export class VaultTestContainer implements TestContainer {
  static readonly rootToken = 'test_root_token';
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('VAULT'))
      .withEnvironment({ VAULT_DEV_ROOT_TOKEN_ID: VaultTestContainer.rootToken, SKIP_SETCAP: 'true' })
      .withExtraHosts([{ host: 'host.docker.internal', ipAddress: 'host-gateway' }])
      .withExposedPorts(8200)
      .withWaitStrategy(Wait.forHttp('/v1/sys/health', 8200).forStatusCode(200))
      .withStartupTimeout(120_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get url(): string {
    if (this.started === undefined) throw new Error('the vault test container is not running');
    return `http://${this.started.getHost()}:${this.started.getMappedPort(8200)}`;
  }
}

const SCYLLADB_MIN_AIO_REQUESTS = 65_536;

function assertEnoughAioRequests(): void {
  const file = '/proc/sys/fs/aio-max-nr';
  if (!existsSync(file)) return;
  const current = Number(readFileSync(file, 'utf8').trim());
  if (current >= SCYLLADB_MIN_AIO_REQUESTS) return;
  throw new Error(`ScyllaDB requires fs.aio-max-nr >= ${SCYLLADB_MIN_AIO_REQUESTS}, but it is ${current}; run sudo sysctl -w fs.aio-max-nr=${SCYLLADB_MIN_AIO_REQUESTS}`);
}

export class ScyllaDBTestContainer implements TestContainer {
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    assertEnoughAioRequests();
    this.started = await new GenericContainer(testImage('SCYLLADB'))
      .withCommand(['--smp', '1', '--memory', '750M'])
      .withExposedPorts(9042)
      .withWaitStrategy(Wait.forLogMessage(/Starting listening for CQL clients/))
      .withStartupTimeout(180_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get host(): string {
    return this.running().getHost();
  }

  get port(): number {
    return this.running().getMappedPort(9042);
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the scylladb test container is not running');
    return this.started;
  }
}

export class MySQLTestContainer implements TestContainer {
  static readonly username = 'test_user';
  static readonly password = 'test_password';
  static readonly database = 'test_db';
  private started?: StartedTestContainer;
  private certificates?: string;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('MYSQL'))
      .withEnvironment({
        MYSQL_ROOT_PASSWORD: MySQLTestContainer.password,
        MYSQL_DATABASE: MySQLTestContainer.database,
        MYSQL_USER: MySQLTestContainer.username,
        MYSQL_PASSWORD: MySQLTestContainer.password,
      })
      .withExposedPorts(3306)
      .withWaitStrategy(Wait.forLogMessage(/port: 3306 +MySQL Community Server/))
      .withStartupTimeout(180_000)
      .start();
    const { exitCode, stdout } = await this.started.exec(['cat', '/var/lib/mysql/ca.pem']);
    if (exitCode !== 0) throw new Error('the mysql test container has no certificate authority file');
    this.certificates = mkdtempSync(join(tmpdir(), 'mysql-ca-'));
    writeFileSync(join(this.certificates, 'ca.pem'), stdout);
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
    if (this.certificates !== undefined) rmSync(this.certificates, { recursive: true, force: true });
    this.certificates = undefined;
  }

  get host(): string {
    return this.running().getHost();
  }

  get port(): number {
    return this.running().getMappedPort(3306);
  }

  get caFile(): string {
    if (this.certificates === undefined) throw new Error('the mysql test container is not running');
    return join(this.certificates, 'ca.pem');
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the mysql test container is not running');
    return this.started;
  }
}

const STARROCKS_LOW_MEMORY_COMMAND = [
  'bash',
  '-c',
  "sed -i 's/-Xmx8192m/-Xmx512m/' /data/deploy/starrocks/fe/conf/fe.conf && echo 'mem_limit = 512M' >> /data/deploy/starrocks/be/conf/be.conf && exec ./entrypoint.sh",
];

export class StarRocksTestContainer implements TestContainer {
  static readonly username = 'root';
  static readonly database = 'test_db';
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('STARROCKS'))
      .withCommand(STARROCKS_LOW_MEMORY_COMMAND)
      .withResourcesQuota({ memory: 1.25 })
      .withExposedPorts(9030, 8030, 8040)
      .withWaitStrategy(Wait.forLogMessage(/Enjoy the journey to StarRocks blazing-fast lake-house engine!/))
      .withStartupTimeout(240_000)
      .start();
    const connection = await createConnection({ host: this.host, port: this.port, user: StarRocksTestContainer.username });
    try {
      await connection.query(`CREATE DATABASE IF NOT EXISTS ${StarRocksTestContainer.database}`);
    } finally {
      await connection.end();
    }
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get host(): string {
    return this.running().getHost();
  }

  get port(): number {
    return this.running().getMappedPort(9030);
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the starrocks test container is not running');
    return this.started;
  }
}

export class TemporalTestContainer implements TestContainer {
  private started?: StartedTestContainer;

  async start(): Promise<void> {
    this.started = await new GenericContainer(testImage('TEMPORAL'))
      .withCommand(['server', 'start-dev', '--ip', '0.0.0.0', '--headless'])
      .withExposedPorts(7233)
      .withWaitStrategy(Wait.forListeningPorts())
      .withStartupTimeout(120_000)
      .start();
  }

  async stop(): Promise<void> {
    await this.started?.stop();
    this.started = undefined;
  }

  get host(): string {
    return this.running().getHost();
  }

  get port(): number {
    return this.running().getMappedPort(7233);
  }

  private running(): StartedTestContainer {
    if (this.started === undefined) throw new Error('the temporal test container is not running');
    return this.started;
  }
}

interface ContainerMap {
  postgres: PostgresTestContainer;
  redis: RedisTestContainer;
  'redis-cluster': RedisClusterTestContainer;
  keycloak: KeycloakTestContainer;
  envoy: EnvoyTestContainer;
  'otel-collector': OtelCollectorTestContainer;
  minio: MinioTestContainer;
  pushgateway: PushgatewayTestContainer;
  kafka: KafkaTestContainer;
  mailpit: MailpitTestContainer;
  elasticsearch: ElasticsearchTestContainer;
  temporal: TemporalTestContainer;
  'mailpit-plain': MailpitTestContainer;
  vault: VaultTestContainer;
  scylladb: ScyllaDBTestContainer;
  mysql: MySQLTestContainer;
  starrocks: StarRocksTestContainer;
  'apm-server': ApmServerTestContainer;
  'otel-collector-apm': ApmCollectorTestContainer;
}

export type ContainerName = keyof ContainerMap;

const factories: { [K in ContainerName]: () => ContainerMap[K] } = {
  postgres: () => new PostgresTestContainer(),
  redis: () => new RedisTestContainer(),
  'redis-cluster': () => new RedisClusterTestContainer(),
  keycloak: () => new KeycloakTestContainer(),
  envoy: () =>
    new EnvoyTestContainer(async () => {
      await ContainerManager.startContainers(['keycloak']);
      return ContainerManager.get('keycloak').port;
    }),
  'otel-collector': () => new OtelCollectorTestContainer(),
  minio: () => new MinioTestContainer(),
  pushgateway: () => new PushgatewayTestContainer(),
  kafka: () => new KafkaTestContainer(),
  mailpit: () => new MailpitTestContainer(),
  elasticsearch: () => new ElasticsearchTestContainer(),
  temporal: () => new TemporalTestContainer(),
  'mailpit-plain': () => new MailpitTestContainer(false),
  vault: () => new VaultTestContainer(),
  scylladb: () => new ScyllaDBTestContainer(),
  mysql: () => new MySQLTestContainer(),
  starrocks: () => new StarRocksTestContainer(),
  'apm-server': () => new ApmServerTestContainer(),
  'otel-collector-apm': () => new ApmCollectorTestContainer(),
};

export class ContainerManager {
  private static readonly instances = new Map<ContainerName, TestContainer>();
  private static readonly pending = new Map<ContainerName, Promise<void>>();

  static extractContainersFromTags(tags: readonly string[]): ContainerName[] {
    const names = new Set<ContainerName>();
    for (const tag of tags) {
      const mapped = TAG_TO_CONTAINER[tag.replace(/^@/, '')];
      if (mapped !== undefined) names.add(mapped as ContainerName);
    }
    return [...names];
  }

  static async startContainers(names: readonly ContainerName[]): Promise<void> {
    await Promise.all(names.map((name) => ContainerManager.start(name)));
  }

  static get<K extends ContainerName>(name: K): ContainerMap[K] {
    const instance = ContainerManager.instances.get(name);
    if (instance === undefined) throw new Error(`the ${name} test container was not started; tag the feature with @needs-${name}`);
    return instance as ContainerMap[K];
  }

  static async stopAll(): Promise<void> {
    await Promise.allSettled(ContainerManager.pending.values());
    const instances = [...ContainerManager.instances.values()];
    ContainerManager.instances.clear();
    ContainerManager.pending.clear();
    await Promise.allSettled(instances.map((instance) => instance.stop()));
  }

  private static start(name: ContainerName): Promise<void> {
    const existing = ContainerManager.pending.get(name);
    if (existing !== undefined) return existing;
    const starting = ContainerManager.startWithRetry(name).then((instance) => {
      ContainerManager.instances.set(name, instance);
    });
    ContainerManager.pending.set(name, starting);
    return starting;
  }

  private static async startWithRetry(name: ContainerName): Promise<TestContainer> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= START_ATTEMPTS; attempt += 1) {
      const instance = factories[name]();
      try {
        await instance.start();
        return instance;
      } catch (error) {
        lastError = error;
        await instance.stop().catch(() => undefined);
      }
    }
    throw lastError;
  }
}
