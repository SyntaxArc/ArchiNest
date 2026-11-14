import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';
import { KeycloakHttpFailure, KeycloakNetworkFailure } from './keycloak.errors.js';
import type { KeycloakRequestKind } from './keycloak.errors.js';
import type { KeycloakConfigSection } from './keycloak.section.js';

export interface KeycloakRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  kind: KeycloakRequestKind;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  form?: Record<string, string | undefined>;
  bearer?: string;
  creating?: boolean;
}

export interface KeycloakResponse {
  status: number;
  headers: IncomingHttpHeaders;
  data: unknown;
}

function buildQuery(query: KeycloakRequest['query']): string {
  if (query === undefined) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.append(key, String(value));
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

function encodeForm(form: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) {
    if (value !== undefined && value !== '') params.append(key, value);
  }
  return params.toString();
}

function parseBody(text: string): unknown {
  if (text === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export class KeycloakHttp {
  private readonly httpAgent: http.Agent;
  private readonly httpsAgent: https.Agent;

  constructor(private readonly config: KeycloakConfigSection) {
    this.httpAgent = new http.Agent({ keepAlive: true });
    const tls: https.AgentOptions = { keepAlive: true, rejectUnauthorized: config.VERIFY_SSL };
    if (config.CA_FILE !== '') tls.ca = readFileSync(config.CA_FILE);
    if (config.CLIENT_CERT_FILE !== '') {
      tls.cert = readFileSync(config.CLIENT_CERT_FILE);
      tls.key = readFileSync(config.CLIENT_KEY_FILE);
    }
    this.httpsAgent = new https.Agent(tls);
  }

  close(): void {
    this.httpAgent.destroy();
    this.httpsAgent.destroy();
  }

  async request(request: KeycloakRequest): Promise<KeycloakResponse> {
    const retriable = request.method === 'GET';
    const attempts = retriable ? this.config.MAX_RETRIES + 1 : 1;
    let lastFailure: KeycloakHttpFailure | KeycloakNetworkFailure | undefined;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      let response: KeycloakResponse;
      try {
        response = await this.send(request);
      } catch (error) {
        lastFailure = error as KeycloakNetworkFailure;
        continue;
      }
      if (response.status >= 200 && response.status < 300) return response;
      const failure = new KeycloakHttpFailure({
        status: response.status,
        body: response.data,
        kind: request.kind,
        method: request.method,
        path: request.path,
        ...(request.creating === undefined ? {} : { creating: request.creating }),
      });
      if (retriable && [502, 503, 504].includes(response.status)) {
        lastFailure = failure;
        continue;
      }
      throw failure;
    }
    throw lastFailure as KeycloakHttpFailure | KeycloakNetworkFailure;
  }

  private send(request: KeycloakRequest): Promise<KeycloakResponse> {
    const url = new URL(`${this.config.baseUrl}${request.path}${buildQuery(request.query)}`);
    const secure = url.protocol === 'https:';
    const headers: Record<string, string> = { accept: 'application/json' };
    let payload: string | undefined;
    if (request.form !== undefined) {
      payload = encodeForm(request.form);
      headers['content-type'] = 'application/x-www-form-urlencoded';
    } else if (request.json !== undefined) {
      payload = JSON.stringify(request.json);
      headers['content-type'] = 'application/json';
    }
    if (payload !== undefined) headers['content-length'] = String(Buffer.byteLength(payload));
    if (request.bearer !== undefined) headers['authorization'] = `Bearer ${request.bearer}`;
    const timeoutMs = this.config.TIMEOUT_SECONDS * 1000;

    return new Promise<KeycloakResponse>((resolve, reject) => {
      const transport = secure ? https : http;
      const outgoing = transport.request(
        url,
        { method: request.method, headers, agent: secure ? this.httpsAgent : this.httpAgent },
        (incoming) => {
          const chunks: Buffer[] = [];
          incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
          incoming.on('error', (error) => reject(new KeycloakNetworkFailure(request.method, request.path, false, error)));
          incoming.on('end', () => {
            resolve({
              status: incoming.statusCode ?? 0,
              headers: incoming.headers,
              data: parseBody(Buffer.concat(chunks).toString('utf8')),
            });
          });
        },
      );
      const timer = setTimeout(() => {
        outgoing.destroy(new Error('request timed out'));
        reject(new KeycloakNetworkFailure(request.method, request.path, true, new Error('request timed out')));
      }, timeoutMs);
      outgoing.on('error', (error) => {
        clearTimeout(timer);
        reject(new KeycloakNetworkFailure(request.method, request.path, false, error));
      });
      outgoing.on('close', () => clearTimeout(timer));
      if (payload !== undefined) outgoing.write(payload);
      outgoing.end();
    });
  }
}
