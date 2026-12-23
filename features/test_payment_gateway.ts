import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ScenarioContext } from './scenario_context.js';

export interface GatewayRequest {
  method: string;
  target: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
}

export type GatewayAnswer =
  | { status: number; body: string; headers?: Record<string, string> }
  | 'drop'
  | 'hang';

export interface FakeGateway {
  url: string;
  requests: GatewayRequest[];
  respond: (request: GatewayRequest) => GatewayAnswer;
}

async function handle(gateway: FakeGateway, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const target = request.url ?? '/';
  const seen: GatewayRequest = {
    method: request.method ?? '',
    target,
    path: new URL(target, 'http://gateway.invalid').pathname,
    headers: request.headers,
    body: Buffer.concat(chunks).toString('utf8'),
  };
  gateway.requests.push(seen);
  const answer = gateway.respond(seen);
  if (answer === 'hang') return;
  if (answer === 'drop') {
    request.socket.destroy();
    return;
  }
  response.writeHead(answer.status, answer.headers).end(answer.body);
}

export async function fakeGateway(world: ScenarioContext, respond: FakeGateway['respond']): Promise<FakeGateway> {
  const gateway: FakeGateway = { url: '', requests: [], respond };
  const server = createServer((request, response) => void handle(gateway, request, response));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  gateway.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  world.onCleanup(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return gateway;
}
