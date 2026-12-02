import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeReply {
  status?: number;
  body?: unknown;
}

export interface FakeRequest {
  method: string;
  path: string;
  body: string;
  authorization: string | undefined;
}

export type FakeHandler = (request: FakeRequest) => FakeReply;

export class FakeKeycloakServer {
  readonly requests: { method: string; path: string }[] = [];
  private readonly handlers = new Map<string, FakeHandler>();
  private server: Server | undefined;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((incoming, outgoing) => this.handle(incoming, outgoing));
    await new Promise<void>((resolve) => this.server?.listen(0, 'localhost', resolve));
    this.url = `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server === undefined) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  on(method: string, path: string, handler: FakeHandler | FakeReply): void {
    this.handlers.set(`${method} ${path}`, typeof handler === 'function' ? handler : () => handler);
  }

  count(method: string, path: string): number {
    return this.requests.filter((request) => request.method === method && request.path === path).length;
  }

  private handle(incoming: IncomingMessage, outgoing: ServerResponse): void {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
      const method = incoming.method ?? 'GET';
      const path = new URL(incoming.url ?? '/', 'http://localhost').pathname;
      this.requests.push({ method, path });
      const handler = this.handlers.get(`${method} ${path}`);
      const reply = handler === undefined ? { status: 404, body: { error: 'no handler' } } : handler({ method, path, body: Buffer.concat(chunks).toString('utf8'), authorization: incoming.headers.authorization });
      outgoing.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      outgoing.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
    });
  }
}
