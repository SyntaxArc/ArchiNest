import * as http from 'node:http';
import * as https from 'node:https';

export interface HttpExchangeRequest {
  method: 'GET' | 'POST';
  headers?: http.OutgoingHttpHeaders;
  body?: string;
  agent?: http.Agent;
  timeoutMs: number;
}

export interface HttpExchangeResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export function httpExchange(url: string, request: HttpExchangeRequest): Promise<HttpExchangeResponse> {
  const target = new URL(url);
  const client = target.protocol === 'http:' ? http : https;
  const headers = { ...request.headers };
  if (request.body !== undefined) headers['content-length'] = Buffer.byteLength(request.body);
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(request.timeoutMs);
    const outgoing = client.request(target, { method: request.method, headers, agent: request.agent, signal });
    outgoing.on('error', reject);
    outgoing.on('response', (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('error', reject);
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) return void outgoing.destroy(new Error('The response is too large'));
        chunks.push(chunk);
      });
      response.on('end', () => {
        resolve({ status: response.statusCode ?? 0, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') });
      });
    });
    outgoing.end(request.body);
  });
}
