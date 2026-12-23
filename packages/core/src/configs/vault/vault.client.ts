import { ConfigurationError } from '../../models/errors/system.errors.js';
import { VaultAuthMethod } from '../sections/vault.section.js';
import type { VaultConfigSection } from '../sections/vault.section.js';
import { staticToken, vaultError, vaultLogin } from './vault.auth.js';
import { VaultStatusError } from './vault.failures.js';
import { VaultTransport } from './vault.http.js';
import type { VaultHttpRequest } from './vault.http.js';

export class VaultClient {
  constructor(
    private readonly transport: VaultTransport,
    readonly token: string,
  ) {}

  request(method: VaultHttpRequest['method'], path: string, body?: VaultHttpRequest['body']): Promise<unknown> {
    return this.transport.send({ method, path, token: this.token, body });
  }

  close(): void {
    this.transport.close();
  }
}

async function authenticate(transport: VaultTransport, config: VaultConfigSection): Promise<string> {
  if (config.AUTH_METHOD === VaultAuthMethod.Token) return staticToken(config);
  const login = await vaultLogin(config);
  const response = await transport.send({ method: 'POST', ...login });
  const token = (response as { auth?: { client_token?: unknown } } | null)?.auth?.client_token;
  if (typeof token !== 'string' || token === '') {
    throw vaultError('vault_auth', `Vault returned no token for ${config.AUTH_METHOD} auth`);
  }
  return token;
}

async function connect(transport: VaultTransport, config: VaultConfigSection): Promise<VaultClient> {
  let token: string;
  try {
    token = await authenticate(transport, config);
  } catch (error) {
    if (error instanceof VaultStatusError) {
      throw vaultError('vault_auth', `Vault authentication failed (${config.AUTH_METHOD})`, error);
    }
    throw error;
  }
  const client = new VaultClient(transport, token);
  try {
    await client.request('GET', 'auth/token/lookup-self');
  } catch (error) {
    if (error instanceof VaultStatusError && (error.status === 400 || error.status === 403)) {
      throw vaultError('vault_auth', `Vault client is not authenticated after ${config.AUTH_METHOD} auth`, error);
    }
    throw error;
  }
  return client;
}

export async function createVaultClient(config: VaultConfigSection): Promise<VaultClient> {
  if (config.ADDR === '') throw vaultError('vault_connect', 'VAULT.ADDR is required when Vault is enabled');
  if ((config.TLS.CLIENT_CERT_PATH === '') !== (config.TLS.CLIENT_KEY_PATH === '')) {
    throw vaultError('vault_tls', 'Both TLS.CLIENT_CERT_PATH and TLS.CLIENT_KEY_PATH must be set for mutual TLS');
  }
  let transport: VaultTransport | undefined;
  try {
    transport = await VaultTransport.create(config);
    return await connect(transport, config);
  } catch (error) {
    transport?.close();
    if (error instanceof ConfigurationError) throw error;
    throw vaultError('vault_connect', 'Failed to connect to Vault', error);
  }
}
