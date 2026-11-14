import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  rawBody: string;
  json: unknown;
  form: URLSearchParams;
}

export interface FakeReply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  delayMs?: number;
  destroy?: boolean;
}

export type FakeHandler = (request: RecordedRequest) => FakeReply | Promise<FakeReply>;

export class FakeKeycloakServer {
  readonly requests: RecordedRequest[] = [];
  private readonly handlers = new Map<string, FakeHandler>();
  private server: Server | undefined;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((incoming, outgoing) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        const url = new URL(incoming.url ?? '/', 'http://localhost');
        const contentType = incoming.headers['content-type'] ?? '';
        const request: RecordedRequest = {
          method: incoming.method ?? 'GET',
          path: url.pathname,
          query: url.searchParams,
          headers: incoming.headers,
          rawBody,
          json: contentType.includes('json') && rawBody !== '' ? (JSON.parse(rawBody) as unknown) : undefined,
          form: contentType.includes('x-www-form-urlencoded') ? new URLSearchParams(rawBody) : new URLSearchParams(),
        };
        this.requests.push(request);
        const handler = this.handlers.get(`${request.method} ${request.path}`);
        void Promise.resolve(handler === undefined ? { status: 404, body: { error: 'no handler' } } : handler(request)).then(
          async (reply) => {
            if (reply.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
            if (reply.destroy === true) {
              incoming.socket.destroy();
              return;
            }
            const body = reply.body === undefined ? '' : JSON.stringify(reply.body);
            outgoing.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...reply.headers });
            outgoing.end(body);
          },
        );
      });
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  on(method: string, path: string, handler: FakeHandler | FakeReply): void {
    this.handlers.set(`${method} ${path}`, typeof handler === 'function' ? handler : () => handler);
  }

  reset(): void {
    this.requests.length = 0;
    this.handlers.clear();
  }

  calls(method: string, path: string): RecordedRequest[] {
    return this.requests.filter((request) => request.method === method && request.path === path);
  }
}
