import type * as Http from 'node:http';
import { loadNodeHttp } from './node-http.utils.js';

export interface HttpExchangeRequest {
  method: 'GET' | 'POST';
  headers?: Http.OutgoingHttpHeaders;
  body?: string;
  agent?: Http.Agent;
  timeoutMs: number;
}

export interface HttpExchangeResponse {
  status: number;
  headers: Http.IncomingHttpHeaders;
  text: string;
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export async function httpExchange(url: string, request: HttpExchangeRequest): Promise<HttpExchangeResponse> {
  const { http, https } = await loadNodeHttp();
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
