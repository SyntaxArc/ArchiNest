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
