import { Logger } from '@nestjs/common';
import { ENV_DELIMITER } from '../env-loader.js';
import type { EnvSource } from '../env-loader.js';
import { vaultToken } from './vault.auth.js';
import { encodePath, vaultRequest } from './vault.http.js';
import { isVaultEnabled, vaultError, vaultSettings } from './vault.settings.js';
import type { VaultSettings } from './vault.settings.js';

const logger = new Logger('VaultSettingsSource');

function flatten(key: string, value: unknown): [string, string][] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return [[key, value.map(String).join(',')]];
  if (typeof value === 'object') {
    return Object.entries(value).flatMap(([child, entry]) => flatten(`${key}${ENV_DELIMITER}${child}`, entry));
  }
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? [[key, String(value)]] : [];
}

async function readSecret(settings: VaultSettings, token: string, path: string): Promise<Record<string, unknown>> {
  const location = `${settings.mountPoint}/${path}`;
  let response: unknown;
  try {
    const url = `${encodePath(settings.mountPoint)}/data/${encodePath(path)}`;
    response = await vaultRequest(settings, { method: 'GET', path: url, token });
  } catch (error) {
    throw vaultError('vault_read_secret', `Failed to read Vault secret at '${location}'`, error);
  }
  const data = (response as { data?: { data?: unknown } } | null)?.data?.data ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw vaultError('vault_read_secret', `Vault secret at '${location}' did not return an object payload`);
  }
  return data as Record<string, unknown>;
}

export async function loadVaultSecrets(env: EnvSource): Promise<Record<string, string>> {
  if (!isVaultEnabled(env)) return {};
  const settings = vaultSettings(env);
  if (settings.secretPaths.length === 0) {
    logger.warn('VAULT__ENABLED is true but VAULT__SECRET_PATHS is empty; skipping Vault load');
    return {};
  }
  const token = await vaultToken(settings);
  const secrets: Record<string, string> = {};
  for (const path of settings.secretPaths) {
    const data = await readSecret(settings, token, path);
    Object.assign(secrets, Object.fromEntries(Object.entries(data).flatMap(([key, value]) => flatten(key, value))));
  }
  return secrets;
}

export async function withVaultSecrets(env: EnvSource): Promise<EnvSource> {
  return { ...env, ...(await loadVaultSecrets(env)) };
}
