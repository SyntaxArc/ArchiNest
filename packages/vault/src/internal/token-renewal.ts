import type { VaultClient, VaultTokenRenewalConfigSection } from '@archinest/core';
import { Logger } from '@nestjs/common';
import { nodeOf } from './responses.js';

const logger = new Logger('VaultAdapter');

export class TokenRenewal {
  renewals = 0;
  private expiresAt: number | undefined;
  private renewable = false;
  private pending: Promise<void> | undefined;

  constructor(private readonly config: VaultTokenRenewalConfigSection) {}

  async ensureFresh(client: VaultClient): Promise<void> {
    if (!this.config.AUTO_RENEW_TOKEN) return;
    this.pending ??= this.refresh(client).finally(() => {
      this.pending = undefined;
    });
    await this.pending;
  }

  reset(): void {
    this.expiresAt = undefined;
    this.renewable = false;
  }

  private async refresh(client: VaultClient): Promise<void> {
    try {
      if (this.expiresAt === undefined) await this.lookUp(client);
      const remaining = (this.expiresAt ?? Number.POSITIVE_INFINITY) - Date.now();
      if (!this.renewable || remaining > this.config.RENEW_THRESHOLD_SECONDS * 1000) return;
      const response = await client.request('POST', 'auth/token/renew-self', {});
      this.renewals += 1;
      const lease = Number(nodeOf(nodeOf(response)['auth'])['lease_duration'] ?? 0);
      this.expiresAt = lease > 0 ? Date.now() + lease * 1000 : undefined;
    } catch (error) {
      logger.warn(`Vault token renewal skipped: ${error instanceof Error ? error.message : 'unknown error'}`);
      this.reset();
    }
  }

  private async lookUp(client: VaultClient): Promise<void> {
    const data = nodeOf(nodeOf(await client.request('GET', 'auth/token/lookup-self'))['data']);
    const ttl = Number(data['ttl'] ?? 0);
    this.renewable = data['renewable'] === true;
    this.expiresAt = ttl > 0 ? Date.now() + ttl * 1000 : Number.POSITIVE_INFINITY;
  }
}
