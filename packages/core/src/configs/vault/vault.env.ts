import { ConfigError, ENV_DELIMITER, loadEnv } from '../env-loader.js';
import type { EnvSource } from '../env-loader.js';
import { VaultConfigSection } from '../sections/vault.section.js';
import { vaultError } from './vault.auth.js';

const PREFIX = `VAULT${ENV_DELIMITER}`;

export function vaultConfigFromEnv(env: EnvSource): VaultConfigSection {
  const settings = Object.entries(env).filter(([name, value]) => name.startsWith(PREFIX) && (value ?? '').trim() !== '');
  try {
    return loadEnv({ VAULT: new VaultConfigSection() }, Object.fromEntries(settings)).VAULT;
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    throw vaultError('vault_config', `Invalid Vault settings: ${error.issues.join('; ')}`, error);
  }
}
