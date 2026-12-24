import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import { ConfigurationError } from '@archinest/core';
import type { EmailConfigSection, EmailTlsMode } from '@archinest/core';

export interface SmtpEnvelope {
  from: string;
  to: string[];
}

async function certificateAuthority(path: string): Promise<Buffer | undefined> {
  if (path === '') return undefined;
  try {
    return await readFile(path);
  } catch (error) {
    throw new ConfigurationError({ operation: 'email_tls', reason: 'unreadable_ca_file' }, { cause: error });
  }
}

function connectFromPort(config: EmailConfigSection, timeoutMs: number): Promise<Socket> {
  const { SMTP_SERVER, SMTP_PORT, SOURCE_ADDRESS, SOURCE_PORT } = config;
  const socket = connect({
    host: SMTP_SERVER,
    port: SMTP_PORT,
    localPort: SOURCE_PORT,
    ...(SOURCE_ADDRESS === '' ? {} : { localAddress: SOURCE_ADDRESS }),
  });
  socket.setTimeout(timeoutMs, () => socket.destroy(Object.assign(new Error('The SMTP connection timed out'), { code: 'ETIMEDOUT' })));
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.once('connect', () => {
      socket.off('error', reject);
      socket.setTimeout(0);
      resolve(socket);
    });
  });
}

export class SmtpSession {
  private ended = false;

  private constructor(
    private readonly connection: SMTPConnection,
    readonly tlsMode: EmailTlsMode,
  ) {
    connection.on('error', () => queueMicrotask(() => this.close()));
    connection.on('end', () => {
      this.ended = true;
    });
  }

  static async open(config: EmailConfigSection): Promise<SmtpSession> {
    const { MODE, CA_FILE } = config.TLS;
    const ca = await certificateAuthority(CA_FILE);
    const timeout = config.POOL.CONNECTION_TIMEOUT * 1000;
    const socket = config.SOURCE_PORT === 0 ? undefined : await connectFromPort(config, timeout);
    const connection = new SMTPConnection({
      ...(socket === undefined ? {} : { connection: socket }),
      host: config.SMTP_SERVER,
      port: config.SMTP_PORT,
      secure: MODE === 'implicit',
      requireTLS: MODE === 'starttls',
      ignoreTLS: MODE === 'none',
      connectionTimeout: timeout,
      greetingTimeout: timeout,
      socketTimeout: timeout,
      ...(config.LOCAL_HOSTNAME === '' ? {} : { name: config.LOCAL_HOSTNAME }),
      ...(config.SOURCE_ADDRESS === '' ? {} : { localAddress: config.SOURCE_ADDRESS }),
      ...(ca === undefined ? {} : { tls: { ca } }),
    });
    const session = new SmtpSession(connection, MODE);
    try {
      await session.exchange((done) => connection.connect(done));
      if (config.USERNAME !== '' && config.PASSWORD !== '') {
        await session.exchange((done) => connection.login({ user: config.USERNAME, pass: config.PASSWORD }, done));
      }
    } catch (error) {
      session.close();
      throw error;
    }
    return session;
  }

  get closed(): boolean {
    return this.ended;
  }

  get encrypted(): boolean {
    return this.connection.secure;
  }

  async send(envelope: SmtpEnvelope, message: Buffer): Promise<void> {
    await this.exchange((done) => this.connection.send(envelope, message, done));
  }

  async quit(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    await new Promise<void>((resolve) => {
      this.connection.once('end', () => resolve());
      this.connection.quit();
    });
  }

  close(): void {
    if (this.ended) return;
    this.ended = true;
    this.connection.close();
  }

  private exchange(command: (done: (error?: Error | null) => void) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const connection = this.connection;
      const settle = (error?: Error | null): void => {
        connection.removeListener('error', settle);
        connection.removeListener('end', onEnd);
        if (error === undefined || error === null) resolve();
        else reject(error);
      };
      const onEnd = (): void => settle(Object.assign(new Error('The SMTP connection was closed'), { code: 'ECONNECTION' }));
      connection.once('error', settle);
      connection.once('end', onEnd);
      command(settle);
    });
  }
}
