import { ConfigurationError } from '../../models/errors/system.errors.js';
import type { EnvSource } from '../env-loader.js';

export enum VaultAuthMethod {
  Token = 'token',
  AppRole = 'approle',
  Kubernetes = 'kubernetes',
  Userpass = 'userpass',
  Ldap = 'ldap',
  Okta = 'okta',
  Jwt = 'jwt',
  Aws = 'aws',
  Azure = 'azure',
  Gcp = 'gcp',
  Github = 'github',
  Cert = 'cert',
}

const TRUTHY = ['1', 'true', 'yes', 'on'];
const FALSY = ['0', 'false', 'no', 'off'];
const UNSUPPORTED_TLS = ['VAULT__TLS__CA_CERT_PATH', 'VAULT__TLS__CLIENT_CERT_PATH', 'VAULT__TLS__CLIENT_KEY_PATH'];

export interface VaultSettings {
  address: string;
  namespace: string;
  authMethod: VaultAuthMethod;
  mountPoint: string;
  secretPaths: string[];
  connectTimeout: number;
  readTimeout: number;
  maxRetries: number;
  env: EnvSource;
}

export function vaultError(operation: string, reason: string, cause?: unknown): ConfigurationError {
  return new ConfigurationError({ operation, reason }, cause === undefined ? {} : { cause });
}

export function optional(env: EnvSource, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value.trim() === '' ? undefined : value;
}

export function isVaultEnabled(env: EnvSource): boolean {
  return TRUTHY.includes((env['VAULT__ENABLED'] ?? '').trim().toLowerCase());
}

function numberOf(env: EnvSource, name: string, fallback: number): number {
  const raw = optional(env, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw vaultError('vault_config', `Invalid number for ${name}`);
  return value;
}

function secretPaths(raw: string | undefined): string[] {
  const text = (raw ?? '').trim();
  if (text === '') return [];
  if (!text.startsWith('[')) return text.split(',').map((part) => part.trim()).filter((part) => part !== '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw vaultError('vault_secret_paths', 'VAULT__SECRET_PATHS is not valid JSON', error);
  }
  if (!Array.isArray(parsed)) throw vaultError('vault_secret_paths', 'VAULT__SECRET_PATHS JSON value must be a list of strings');
  return parsed.map(String);
}

function authMethod(env: EnvSource): VaultAuthMethod {
  const raw = (optional(env, 'VAULT__AUTH_METHOD') ?? VaultAuthMethod.Token).trim().toLowerCase();
  const methods: string[] = Object.values(VaultAuthMethod);
  if (!methods.includes(raw)) throw vaultError('vault_config', `Invalid VAULT__AUTH_METHOD: ${raw}`);
  return raw as VaultAuthMethod;
}

function checkTls(env: EnvSource): void {
  const verify = (optional(env, 'VAULT__TLS__VERIFY_SSL') ?? 'true').trim().toLowerCase();
  if (!TRUTHY.includes(verify) && !FALSY.includes(verify)) {
    throw vaultError('vault_config', 'Invalid VAULT__TLS__VERIFY_SSL: use one of 1/true/yes/on or 0/false/no/off');
  }
  const unsupported = UNSUPPORTED_TLS.filter((name) => optional(env, name) !== undefined);
  if (FALSY.includes(verify)) unsupported.push('VAULT__TLS__VERIFY_SSL=false');
  if (unsupported.length > 0) {
    throw vaultError(
      'vault_tls',
      `${unsupported.join(', ')} is not supported by the settings source; trust a private CA with NODE_EXTRA_CA_CERTS`,
    );
  }
}

export function vaultSettings(env: EnvSource): VaultSettings {
  const address = optional(env, 'VAULT__ADDR');
  if (address === undefined) throw vaultError('vault_connect', 'VAULT.ADDR is required when Vault is enabled');
  checkTls(env);
  return {
    address: address.replace(/\/+$/, ''),
    namespace: optional(env, 'VAULT__NAMESPACE') ?? '',
    authMethod: authMethod(env),
    mountPoint: optional(env, 'VAULT__MOUNT_POINT') ?? 'secret',
    secretPaths: secretPaths(env['VAULT__SECRET_PATHS']),
    connectTimeout: numberOf(env, 'VAULT__HTTP__CONNECT_TIMEOUT', 5),
    readTimeout: numberOf(env, 'VAULT__HTTP__READ_TIMEOUT', 10),
    maxRetries: numberOf(env, 'VAULT__HTTP__RETRIES_MAX_ATTEMPTS', 3),
    env,
  };
}
