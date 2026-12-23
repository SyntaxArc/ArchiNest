import { ConfigurationError, createVaultClient, VaultAuthMethod } from '@archinest/core';
import type { VaultClient, VaultConfigSection } from '@archinest/core';
import { Logger } from '@nestjs/common';
import { isDenied, mapVaultError } from './error-mapping.js';
import { TokenRenewal } from './token-renewal.js';

const logger = new Logger('VaultAdapter');

export class VaultSession {
  readonly renewal: TokenRenewal;
  private current: VaultClient | undefined;
  private relogin: Promise<boolean> | undefined;
  private readonly retired: VaultClient[] = [];

  constructor(private readonly config: VaultConfigSection) {
    this.renewal = new TokenRenewal(config.TOKEN_RENEWAL);
  }

  async connect(): Promise<void> {
    this.current = await createVaultClient(this.config);
  }

  get client(): VaultClient {
    if (this.current === undefined) {
      throw new ConfigurationError({ operation: 'vault_connect', reason: 'The Vault adapter is not connected' });
    }
    return this.current;
  }

  async run<T>(operation: string, call: (client: VaultClient) => Promise<T>): Promise<T> {
    await this.renewal.ensureFresh(this.client);
    const client = this.client;
    try {
      return await call(client);
    } catch (error) {
      if (!isDenied(error) || !(await this.reauthenticate(client))) throw mapVaultError(error, operation);
    }
    try {
      return await call(this.client);
    } catch (error) {
      throw mapVaultError(error, operation);
    }
  }

  close(): void {
    for (const client of this.retired.splice(0)) client.close();
    this.current?.close();
    this.current = undefined;
  }

  private async reauthenticate(rejected: VaultClient): Promise<boolean> {
    if (this.config.AUTH_METHOD === VaultAuthMethod.Token) return false;
    if (this.current !== rejected) return true;
    this.relogin ??= this.login().finally(() => {
      this.relogin = undefined;
    });
    return this.relogin;
  }

  private async login(): Promise<boolean> {
    try {
      const next = await createVaultClient(this.config);
      if (this.current !== undefined) this.retired.push(this.current);
      this.current = next;
      this.renewal.reset();
      logger.log(`Re-authenticated to Vault (${this.config.AUTH_METHOD})`);
      return true;
    } catch (error) {
      logger.warn(`Vault re-authentication failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      return false;
    }
  }
}
