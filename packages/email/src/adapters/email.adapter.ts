import { Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { BaseConfig, BaseError, ConfigurationError, UnavailableError } from '@archinest/core';
import type { EmailConfigSection } from '@archinest/core';
import { addresses, buildMessage } from '../internal/message.js';
import type { SmtpEnvelope } from '../internal/smtp-session.js';
import { EmailPort } from '../ports/email.port.js';
import type { SendEmailOptions } from '../ports/email.types.js';
import { AttachmentHandler } from './attachment-handler.js';
import type { EmailConnectionManager } from './connection-manager.js';
import { EmailConnectionPool } from './connection-pool.js';

const PERMANENT_FAILURE_CODE = 500;
const TRACER_NAME = '@archinest/email';

export class EmailAdapter extends EmailPort implements OnModuleDestroy {
  readonly connectionPool: EmailConnectionPool;
  private readonly logger = new Logger(EmailAdapter.name);
  private readonly attachments: AttachmentHandler;

  constructor(private readonly config: EmailConfigSection = BaseConfig.globalConfig().EMAIL) {
    super();
    const issues = config.validate();
    if (issues.length > 0) throw new ConfigurationError({ operation: 'email_config', issues });
    this.connectionPool = new EmailConnectionPool(config);
    this.attachments = new AttachmentHandler(config.ATTACHMENTS);
  }

  async sendEmail(
    toEmail: string | readonly string[],
    subject: string,
    body: string,
    options: SendEmailOptions = {},
  ): Promise<void> {
    const to = addresses(toEmail);
    const cc = addresses(options.cc);
    const bcc = addresses(options.bcc);
    const attributes = {
      'network.protocol.name': 'smtp',
      'server.address': this.config.SMTP_SERVER,
      'server.port': this.config.SMTP_PORT,
      'email.recipient_count': to.length + cc.length + bcc.length,
      'email.attachment_count': options.attachments?.length ?? 0,
    };
    await trace
      .getTracer(TRACER_NAME)
      .startActiveSpan('email.send', { kind: SpanKind.CLIENT, attributes }, async (span) => {
        try {
          await this.withConnection(async (connection) => {
            const from = this.sender();
            const message = await buildMessage({ from, to, cc, bcc, subject, body }, options, this.attachments);
            await this.deliver(connection, { from, to: [...to, ...cc, ...bcc] }, message);
          });
        } catch (error) {
          if (error instanceof BaseError) span.recordException({ name: error.constructor.name, message: error.message });
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw error;
        } finally {
          span.end();
        }
      });
  }

  async close(): Promise<void> {
    await this.connectionPool.close();
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  private async withConnection(work: (connection: EmailConnectionManager) => Promise<void>): Promise<void> {
    const connection = await this.connectionPool.getConnection();
    try {
      await work(connection);
    } finally {
      this.connectionPool.returnConnection(connection);
    }
  }

  private async deliver(connection: EmailConnectionManager, envelope: SmtpEnvelope, message: Buffer): Promise<void> {
    let lastError: unknown;
    for (let attempt = 0; attempt < this.config.MAX_RETRIES; attempt += 1) {
      if (connection.session === undefined) await connection.connect();
      const session = connection.session;
      if (session === undefined) {
        lastError = connection.lastError;
        continue;
      }
      try {
        await session.send(envelope, message);
        this.logger.debug('Email sent successfully');
        return;
      } catch (error) {
        lastError = error;
        connection.discard();
        const code = (error as { responseCode?: number }).responseCode;
        if (code !== undefined && code >= PERMANENT_FAILURE_CODE) break;
      }
    }
    throw new UnavailableError({ resourceType: 'SMTP' }, { cause: lastError });
  }

  private sender(): string {
    const sender = this.config.FROM_ADDRESS || this.config.USERNAME || 'no-reply@example.com';
    if (!sender.includes('@')) this.logger.warn('The email sender is not an address; set EMAIL.FROM_ADDRESS');
    return sender;
  }
}
