import { Logger } from '@nestjs/common';
import { ENV_DELIMITER } from '../env-loader.js';
import type { EnvSource } from '../env-loader.js';
import type { VaultConfigSection } from '../sections/vault.section.js';
import { vaultError } from './vault.auth.js';
import { createVaultClient } from './vault.client.js';
import type { VaultClient } from './vault.client.js';
import { vaultConfigFromEnv } from './vault.env.js';
import { encodeVaultPath } from './vault.path.js';

const logger = new Logger('VaultSettingsSource');
const TRUTHY = ['1', 'true', 'yes', 'on'];

function flatten(key: string, value: unknown): [string, string][] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return [[key, value.map(String).join(',')]];
  if (typeof value === 'object') {
    return Object.entries(value).flatMap(([child, entry]) => flatten(`${key}${ENV_DELIMITER}${child}`, entry));
  }
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? [[key, String(value)]] : [];
}

async function readSecret(client: VaultClient, config: VaultConfigSection, path: string): Promise<Record<string, unknown>> {
  const location = `${config.MOUNT_POINT}/${path}`;
  let response: unknown;
  try {
    response = await client.request('GET', `${encodeVaultPath(config.MOUNT_POINT)}/data/${encodeVaultPath(path)}`);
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
  if (!TRUTHY.includes((env['VAULT__ENABLED'] ?? '').trim().toLowerCase())) return {};
  const config = vaultConfigFromEnv(env);
  if (config.SECRET_PATHS.length === 0) {
    logger.warn('VAULT__ENABLED is true but VAULT__SECRET_PATHS is empty; skipping Vault load');
    return {};
  }
  const client = await createVaultClient(config);
  try {
    const secrets: Record<string, string> = {};
    for (const path of config.SECRET_PATHS) {
      const data = await readSecret(client, config, path);
      Object.assign(secrets, Object.fromEntries(Object.entries(data).flatMap(([key, value]) => flatten(key, value))));
    }
    return secrets;
  } finally {
    client.close();
  }
}

export async function withVaultSecrets(env: EnvSource): Promise<EnvSource> {
  return { ...env, ...(await loadVaultSecrets(env)) };
}
