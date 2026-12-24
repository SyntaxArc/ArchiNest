import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';
import { KeycloakInternalError, KeycloakInvalidCredentialsError } from '@archinest/core';
import type { KeycloakConfigSection, KeycloakTlsConfigSection } from '@archinest/core';
import type { TokenSet } from '../protocols/oidc/oidc.types.js';
import { KeycloakHttpFailure, KeycloakNetworkFailure, mapKeycloakFailure } from './error-mapping.js';
import type { KeycloakRequestKind } from './error-mapping.js';
import { segment, toTokenSet } from './payload.js';

const ADMIN_TOKEN_SKEW_MS = 10_000;

export interface KeycloakRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  kind: KeycloakRequestKind;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  form?: Record<string, string | string[] | undefined>;
  bearer?: string;
  creating?: boolean;
  binary?: boolean;
}

export interface KeycloakResponse {
  status: number;
  headers: IncomingHttpHeaders;
  data: unknown;
}

export type AdminRequest = Pick<KeycloakRequest, 'query' | 'json' | 'creating' | 'binary'> & { realm?: string };

function buildQuery(query: KeycloakRequest['query']): string {
  if (query === undefined) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.append(key, String(value));
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

function encodeForm(form: NonNullable<KeycloakRequest['form']>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== '') params.append(key, item);
    }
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

function tlsOptions({ VERIFY_SSL, CLIENT_CERT_FILE, CLIENT_KEY_FILE }: KeycloakTlsConfigSection): https.AgentOptions {
  const tls: https.AgentOptions = { rejectUnauthorized: VERIFY_SSL !== false };
  if (typeof VERIFY_SSL === 'string') tls.ca = readFileSync(VERIFY_SSL);
  if (CLIENT_CERT_FILE !== '') {
    tls.cert = readFileSync(CLIENT_CERT_FILE);
    tls.key = readFileSync(CLIENT_KEY_FILE === '' ? CLIENT_CERT_FILE : CLIENT_KEY_FILE);
  }
  return tls;
}

export class KeycloakConnection {
  readonly clientUuids = new Map<string, string>();
  private readonly httpAgent: http.Agent;
  private readonly httpsAgent: https.Agent;
  private adminState: { token: string; expiresAt: number } | undefined;
  private adminInflight: Promise<string> | undefined;

  constructor(readonly config: KeycloakConfigSection) {
    this.httpAgent = new http.Agent({ keepAlive: true });
    this.httpsAgent = new https.Agent({ keepAlive: true, ...tlsOptions(config.TLS) });
  }

  get realmPath(): string {
    return `/realms/${segment(this.config.REALM_NAME)}`;
  }

  get openIdPath(): string {
    return `${this.realmPath}/protocol/openid-connect`;
  }

  private adminPath(realm: string = this.config.REALM_NAME): string {
    return realm === '' ? '/admin/realms' : `/admin/realms/${segment(realm)}`;
  }

  close(): void {
    this.httpAgent.destroy();
    this.httpsAgent.destroy();
  }

  async request(request: KeycloakRequest): Promise<KeycloakResponse> {
    try {
      return await this.execute(request);
    } catch (error) {
      if (error instanceof KeycloakHttpFailure || error instanceof KeycloakNetworkFailure) {
        throw mapKeycloakFailure(error);
      }
      throw error;
    }
  }

  openIdForm(endpoint: string, form: Record<string, string | undefined>): Promise<KeycloakResponse> {
    const { CLIENT_ID, CLIENT_SECRET_KEY } = this.config;
    return this.request({
      method: 'POST',
      path: `${this.openIdPath}/${endpoint}`,
      kind: 'token',
      form: { client_id: CLIENT_ID, client_secret: CLIENT_SECRET_KEY === '' ? undefined : CLIENT_SECRET_KEY, ...form },
    });
  }

  async tokenRequest(form: Record<string, string | undefined>): Promise<TokenSet> {
    return toTokenSet((await this.openIdForm('token', form)).data);
  }

  async admin(method: KeycloakRequest['method'], path: string, extra: AdminRequest = {}): Promise<KeycloakResponse> {
    for (let attempt = 0; ; attempt += 1) {
      const bearer = await this.adminToken();
      const { realm, ...options } = extra;
      try {
        return await this.request({ method, path: `${this.adminPath(realm)}${path}`, kind: 'admin', bearer, ...options });
      } catch (error) {
        const expired =
          error instanceof KeycloakInternalError &&
          attempt === 0 &&
          error.details?.['reason'] === 'admin credentials rejected';
        if (!expired) throw error;
        this.adminState = undefined;
      }
    }
  }

  private adminCredentials(): { realm: string; form: Record<string, string> } {
    const { ADMIN, CLIENT_ID, CLIENT_SECRET_KEY, REALM_NAME } = this.config;
    const secret: Record<string, string> = ADMIN.CLIENT_SECRET_KEY === '' ? {} : { client_secret: ADMIN.CLIENT_SECRET_KEY };
    if (ADMIN.USERNAME !== '') {
      return {
        realm: ADMIN.REALM_NAME,
        form: {
          grant_type: 'password',
          client_id: ADMIN.CLIENT_ID,
          ...secret,
          username: ADMIN.USERNAME,
          password: ADMIN.PASSWORD,
        },
      };
    }
    if (ADMIN.CLIENT_SECRET_KEY !== '') {
      return { realm: ADMIN.REALM_NAME, form: { grant_type: 'client_credentials', client_id: ADMIN.CLIENT_ID, ...secret } };
    }
    if (CLIENT_ID !== '' && CLIENT_SECRET_KEY !== '') {
      return {
        realm: REALM_NAME,
        form: { grant_type: 'client_credentials', client_id: CLIENT_ID, client_secret: CLIENT_SECRET_KEY },
      };
    }
    throw new KeycloakInternalError({ reason: 'admin credentials are not configured' });
  }

  private async adminToken(): Promise<string> {
    if (this.adminState !== undefined && this.adminState.expiresAt > Date.now()) return this.adminState.token;
    this.adminInflight ??= this.fetchAdminToken().finally(() => {
      this.adminInflight = undefined;
    });
    return this.adminInflight;
  }

  private async fetchAdminToken(): Promise<string> {
    const { realm, form } = this.adminCredentials();
    let tokenSet: TokenSet;
    try {
      const response = await this.request({
        method: 'POST',
        path: `/realms/${segment(realm)}/protocol/openid-connect/token`,
        kind: 'token',
        form,
      });
      tokenSet = toTokenSet(response.data);
    } catch (error) {
      if (error instanceof KeycloakInvalidCredentialsError) {
        throw new KeycloakInternalError(
          { reason: 'admin credentials rejected' },
          { cause: error, message: 'Keycloak admin credentials rejected' },
        );
      }
      throw error;
    }
    this.adminState = {
      token: tokenSet.accessToken,
      expiresAt: Date.now() + Math.max(tokenSet.expiresIn * 1000 - ADMIN_TOKEN_SKEW_MS, 0),
    };
    return tokenSet.accessToken;
  }

  private async execute(request: KeycloakRequest): Promise<KeycloakResponse> {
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
    const headers: Record<string, string> = {
      accept: request.binary === true ? 'application/octet-stream' : 'application/json, */*;q=0.5',
    };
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
    const timeoutMs = this.config.TIMEOUT * 1000;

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
            const status = incoming.statusCode ?? 0;
            const body = Buffer.concat(chunks);
            const data = request.binary === true && status < 300 ? body : parseBody(body.toString('utf8'));
            resolve({ status, headers: incoming.headers, data });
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
