import { BaseConfig, ConfigurationError, encodeVaultPath, InvalidArgumentError, NotFoundError } from '@archinest/core';
import type { VaultConfigSection, VaultLeaseDto } from '@archinest/core';
import type { OnApplicationShutdown } from '@nestjs/common';
import { mountPath, required, segment } from '../internal/arguments.js';
import { leaseOf, nodeOf, textOf } from '../internal/responses.js';
import { SecretCache } from '../internal/secret-cache.js';
import { VaultSession } from '../internal/session.js';
import { VaultPort } from '../ports/vault.port.js';

export class VaultAdapter extends VaultPort implements OnApplicationShutdown {
  private readonly session: VaultSession;
  private readonly cache: SecretCache;

  constructor(private readonly config: VaultConfigSection = BaseConfig.globalConfig().VAULT) {
    super();
    this.session = new VaultSession(config);
    this.cache = new SecretCache(config.SECRET_CACHE_TTL);
  }

  get token(): string {
    return this.session.client.token;
  }

  get tokenRenewCount(): number {
    return this.session.renewal.renewals;
  }

  async connect(): Promise<void> {
    await this.session.connect();
  }

  close(): void {
    this.cache.clear();
    this.session.close();
  }

  onApplicationShutdown(): void {
    this.close();
  }

  clearSecretCache(): void {
    this.cache.clear();
  }

  async readSecret(path: string, mountPoint = this.config.MOUNT_POINT): Promise<Record<string, unknown>> {
    const location = this.secretPath(mountPoint, 'data', required(path, 'path'));
    return this.cache.through(location, () =>
      this.session.run('read_secret', async (client) => {
        const data = nodeOf(await client.request('GET', location))['data'];
        const secret = nodeOf(data)['data'] ?? {};
        if (typeof secret !== 'object' || Array.isArray(secret)) {
          throw new ConfigurationError({ operation: 'read_secret', reason: 'The Vault secret is not an object' });
        }
        return secret as Record<string, unknown>;
      }),
    );
  }

  async writeSecret(path: string, secret: Readonly<Record<string, unknown>>, mountPoint = this.config.MOUNT_POINT): Promise<void> {
    const location = this.secretPath(mountPoint, 'data', required(path, 'path'));
    if (Object.keys(secret).length === 0) throw new InvalidArgumentError({ argumentName: 'secret' });
    await this.session.run('write_secret', (client) => client.request('POST', location, { data: secret }));
    this.cache.clear();
  }

  async deleteSecret(path: string, mountPoint = this.config.MOUNT_POINT): Promise<void> {
    const location = this.secretPath(mountPoint, 'metadata', required(path, 'path'));
    await this.session.run('delete_secret', (client) => client.request('DELETE', location));
    this.cache.clear();
  }

  async listSecrets(path: string, mountPoint = this.config.MOUNT_POINT): Promise<string[]> {
    const location = `${this.secretPath(mountPoint, 'metadata', path)}?list=true`;
    return this.session.run('list_secrets', async (client) => {
      const keys = nodeOf(nodeOf(await client.request('GET', location))['data'])['keys'];
      return Array.isArray(keys) ? keys.map(String) : [];
    });
  }

  async getDynamicCredentials(
    mountPoint: string,
    role: string,
    parameters?: Readonly<Record<string, unknown>>,
  ): Promise<VaultLeaseDto> {
    const location = `${mountPath(required(mountPoint, 'mount_point'))}/creds/${segment(role, 'role')}`;
    return this.session.run('get_dynamic_credentials', async (client) => {
      const response = await (parameters === undefined
        ? client.request('GET', location)
        : client.request('POST', location, parameters));
      if (response === null) throw new NotFoundError({ resourceType: 'vault_role' });
      return leaseOf(response, '', true);
    });
  }

  async renewLease(leaseId: string, increment?: number): Promise<VaultLeaseDto> {
    const body = { lease_id: required(leaseId, 'lease_id'), ...(increment === undefined ? {} : { increment }) };
    return this.session.run('renew_lease', async (client) =>
      leaseOf(await client.request('PUT', 'sys/leases/renew', body), leaseId, false),
    );
  }

  async revokeLease(leaseId: string): Promise<void> {
    const body = { lease_id: required(leaseId, 'lease_id') };
    await this.session.run('revoke_lease', (client) => client.request('PUT', 'sys/leases/revoke', body));
  }

  async encrypt(keyName: string, plaintext: string, mountPoint = 'transit'): Promise<string> {
    const location = `${mountPath(mountPoint)}/encrypt/${segment(keyName, 'key_name')}`;
    const body = { plaintext: Buffer.from(required(plaintext, 'plaintext'), 'utf8').toString('base64') };
    return this.session.run('encrypt', async (client) =>
      textOf(nodeOf(nodeOf(await client.request('POST', location, body))['data']), 'ciphertext'),
    );
  }

  async decrypt(keyName: string, ciphertext: string, mountPoint = 'transit'): Promise<string> {
    const location = `${mountPath(mountPoint)}/decrypt/${segment(keyName, 'key_name')}`;
    const body = { ciphertext: required(ciphertext, 'ciphertext') };
    return this.session.run('decrypt', async (client) => {
      const data = nodeOf(nodeOf(await client.request('POST', location, body))['data']);
      return Buffer.from(textOf(data, 'plaintext'), 'base64').toString('utf8');
    });
  }

  private secretPath(mountPoint: string, kind: 'data' | 'metadata', path: string): string {
    return `${mountPath(mountPoint)}/${kind}/${encodeVaultPath(path)}`;
  }
}
