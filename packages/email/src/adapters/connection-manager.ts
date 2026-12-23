import { trace } from '@opentelemetry/api';
import { ConfigurationError, InvalidArgumentError } from '@archinest/core';
import type { EmailConfigSection } from '@archinest/core';
import { SmtpSession } from '../internal/smtp-session.js';

export class EmailConnectionManager {
  session: SmtpSession | undefined;
  lastUsed: number | undefined;
  lastError: unknown;

  constructor(private readonly config: EmailConfigSection) {
    this.validateSecurity();
  }

  async connect(): Promise<void> {
    if (this.config.SMTP_SERVER === '') throw new InvalidArgumentError({ argumentName: 'SMTP_SERVER' });
    this.validateSecurity();
    try {
      this.session = await SmtpSession.open(this.config);
      trace.getActiveSpan()?.setAttribute('email.tls_mode', this.session.tlsMode);
      this.lastUsed = Date.now();
      this.lastError = undefined;
    } catch (error) {
      if (error instanceof ConfigurationError) throw error;
      this.session = undefined;
      this.lastError = error;
    }
  }

  async disconnect(): Promise<void> {
    const session = this.session;
    this.session = undefined;
    await session?.quit();
  }

  discard(): void {
    this.session?.close();
    this.session = undefined;
  }

  async refreshIfNeeded(): Promise<void> {
    if (this.session === undefined || this.session.closed || this.lastUsed === undefined) {
      this.discard();
      await this.connect();
      return;
    }
    if (Date.now() - this.lastUsed > this.config.POOL.CONNECTION_REFRESH_SECONDS * 1000) {
      await this.disconnect();
      await this.connect();
    }
  }

  private validateSecurity(): void {
    const { USERNAME, PASSWORD, TLS } = this.config;
    if ((USERNAME === '') !== (PASSWORD === '')) {
      throw new ConfigurationError({ operation: 'email_credentials', reason: 'USERNAME and PASSWORD must be set together' });
    }
    if (TLS.MODE === 'none' && USERNAME !== '') {
      throw new ConfigurationError({
        operation: 'email_credentials',
        reason: "SMTP authentication requires TLS.MODE 'starttls' or 'implicit'",
      });
    }
  }
}
