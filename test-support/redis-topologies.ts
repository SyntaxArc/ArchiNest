import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { GenericContainer, Network, Wait } from 'testcontainers';
import type { StartedTestContainer } from 'testcontainers';
import { testImage } from '../scripts/test-images.js';
import { acquire, environmentValue } from './environment.js';
import type { Service } from './environment.js';

const READY = Wait.forLogMessage(/Ready to accept connections/);
const POLL_INTERVAL_MS = 500;
const POLL_ATTEMPTS = 120;

async function until(description: string, check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error(`timed out waiting for ${description}`);
}

async function cli(container: StartedTestContainer, ...args: string[]): Promise<string> {
  const result = await container.exec(['redis-cli', ...args]);
  return result.output;
}

async function startCluster(): Promise<Service<string>> {
  const network = await new Network().start();
  let container: StartedTestContainer | undefined;
  try {
    container = await new GenericContainer(testImage('REDIS'))
      .withNetwork(network)
      .withCommand(['redis-server', '--cluster-enabled', 'yes', '--cluster-bus-port-protected-mode', 'no', '--cluster-config-file', '/data/nodes.conf', '--appendonly', 'no', '--save', ''])
      .withExposedPorts(6379)
      .withWaitStrategy(READY)
      .withStartupTimeout(60_000)
      .start();
    const host = container.getHost() === 'localhost' ? '127.0.0.1' : container.getHost();
    const port = container.getMappedPort(6379);
    await cli(container, 'cluster', 'addslotsrange', '0', '16383');
    await cli(container, 'config', 'set', 'cluster-announce-ip', host);
    await cli(container, 'config', 'set', 'cluster-announce-port', String(port));
    const node = container;
    await until('the cluster to be ready', async () => (await cli(node, 'cluster', 'info')).includes('cluster_state:ok'));
    return {
      value: `${host}:${port}`,
      stop: async () => {
        await node.stop();
        await network.stop();
      },
    };
  } catch (error) {
    await container?.stop().catch(() => undefined);
    await network.stop().catch(() => undefined);
    throw error;
  }
}

export function redisCluster(): Promise<Service<string> | undefined> {
  return acquire('redis cluster', environmentValue('ARCHINEST_TEST_REDIS_CLUSTER_NODES'), startCluster);
}

const SERVICE_NAME = 'mymaster';
const LOOPBACK = '127.0.0.1';

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function startNode(image: string, command: string[], started: StartedTestContainer[]): Promise<StartedTestContainer> {
  const container = await new GenericContainer(image)
    .withNetworkMode('host')
    .withCommand(command)
    .withWaitStrategy(READY)
    .withStartupTimeout(60_000)
    .start();
  started.push(container);
  return container;
}

async function startSentinel(): Promise<Service<string>> {
  const started: StartedTestContainer[] = [];
  try {
    const image = testImage('REDIS');
    const [masterPort, replicaPort, sentinelPort] = [await freePort(), await freePort(), await freePort()];
    const node = (port: number): string[] => ['redis-server', '--bind', LOOPBACK, '--port', String(port), '--save', '', '--appendonly', 'no'];
    await startNode(image, node(masterPort), started);
    const replica = await startNode(image, [...node(replicaPort), '--replicaof', LOOPBACK, String(masterPort)], started);
    await until('the replica to sync', async () =>
      (await cli(replica, '-h', LOOPBACK, '-p', String(replicaPort), 'info', 'replication')).includes('master_link_status:up'),
    );
    const configuration = [
      `bind ${LOOPBACK}`,
      `port ${sentinelPort}`,
      `sentinel monitor ${SERVICE_NAME} ${LOOPBACK} ${masterPort} 1`,
      `sentinel down-after-milliseconds ${SERVICE_NAME} 5000`,
    ].join('\\n');
    const sentinel = await new GenericContainer(image)
      .withNetworkMode('host')
      .withCommand(['sh', '-c', `printf '${configuration}\\n' > /tmp/sentinel.conf && exec redis-sentinel /tmp/sentinel.conf`])
      .withWaitStrategy(Wait.forLogMessage(/Sentinel ID is/))
      .withStartupTimeout(60_000)
      .start();
    started.push(sentinel);
    await until('the sentinel to see a healthy replica', async () => {
      const replicas = await cli(sentinel, '-h', LOOPBACK, '-p', String(sentinelPort), 'sentinel', 'replicas', SERVICE_NAME);
      return replicas.includes(String(replicaPort)) && !/s_down|disconnected/.test(replicas);
    });
    return {
      value: `${LOOPBACK}:${sentinelPort}`,
      stop: async () => {
        await Promise.allSettled(started.map((container) => container.stop()));
      },
    };
  } catch (error) {
    await Promise.allSettled(started.map((container) => container.stop()));
    throw error;
  }
}

export function redisSentinel(): Promise<Service<string> | undefined> {
  return acquire('redis sentinel', environmentValue('ARCHINEST_TEST_REDIS_SENTINEL'), startSentinel);
}
