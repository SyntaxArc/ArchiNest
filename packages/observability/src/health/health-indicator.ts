import { connect } from 'node:net';

export type HealthStatus = 'up' | 'down';

export interface HealthIndicatorResult {
  status: HealthStatus;
  details?: Record<string, unknown>;
}

export abstract class HealthIndicator {
  abstract readonly name: string;

  abstract check(): Promise<HealthIndicatorResult> | HealthIndicatorResult;
}

export class FunctionHealthIndicator extends HealthIndicator {
  constructor(
    readonly name: string,
    private readonly probe: () => Promise<HealthIndicatorResult | boolean | void> | HealthIndicatorResult | boolean | void,
  ) {
    super();
  }

  async check(): Promise<HealthIndicatorResult> {
    const outcome = await this.probe();
    if (typeof outcome === 'object' && outcome !== null) return outcome;
    return { status: outcome === false ? 'down' : 'up' };
  }
}

export function healthIndicator(
  name: string,
  probe: () => Promise<HealthIndicatorResult | boolean | void> | HealthIndicatorResult | boolean | void,
): HealthIndicator {
  return new FunctionHealthIndicator(name, probe);
}

const PROBES = ['check', 'healthCheck', 'validateHealthiness', 'ping'] as const;

export type AdapterProbes = Partial<Record<(typeof PROBES)[number], (name: string) => unknown>>;

function adapterResult(outcome: unknown, name: string): HealthIndicatorResult {
  if (typeof outcome === 'boolean') return { status: outcome ? 'up' : 'down' };
  if (typeof outcome !== 'object' || outcome === null) return { status: 'up' };
  const report = outcome as Record<string, unknown>;
  const entry = (typeof report['status'] === 'string' ? report : report[name]) as { status?: unknown; code?: unknown } | undefined;
  const status = entry?.status === 'up' || entry?.status === 'healthy' ? 'up' : 'down';
  return typeof entry?.code === 'string' ? { status, details: { code: entry.code } } : { status };
}

export class AdapterHealthIndicator extends HealthIndicator {
  private readonly probe: (typeof PROBES)[number];

  constructor(
    readonly name: string,
    private readonly adapter: AdapterProbes,
  ) {
    super();
    const probe = PROBES.find((method) => typeof adapter[method] === 'function');
    if (probe === undefined) throw new TypeError(`The health check ${name} needs an adapter with ${PROBES.join('(), ')}()`);
    this.probe = probe;
  }

  async check(): Promise<HealthIndicatorResult> {
    return adapterResult(await this.adapter[this.probe]?.(this.name), this.name);
  }
}

export class MemoryHealthIndicator extends HealthIndicator {
  constructor(
    private readonly maxHeapBytes: number,
    readonly name = 'memory',
  ) {
    super();
  }

  check(): HealthIndicatorResult {
    const { heapUsed, rss } = process.memoryUsage();
    return {
      status: heapUsed <= this.maxHeapBytes ? 'up' : 'down',
      details: { heap_used_bytes: heapUsed, rss_bytes: rss, max_heap_bytes: this.maxHeapBytes },
    };
  }
}

export class TcpHealthIndicator extends HealthIndicator {
  constructor(
    readonly name: string,
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs = 1000,
  ) {
    super();
  }

  check(): Promise<HealthIndicatorResult> {
    return new Promise((resolve) => {
      const socket = connect({ host: this.host, port: this.port });
      const done = (status: 'up' | 'down', reason?: string): void => {
        socket.destroy();
        resolve({ status, details: { host: this.host, port: this.port, ...(reason === undefined ? {} : { reason }) } });
      };
      socket.setTimeout(this.timeoutMs, () => done('down', 'timeout'));
      socket.once('connect', () => done('up'));
      socket.once('error', (error) => done('down', error.name));
    });
  }
}
