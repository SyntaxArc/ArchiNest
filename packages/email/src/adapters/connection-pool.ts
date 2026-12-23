import { UnavailableError } from '@archinest/core';
import type { EmailConfigSection } from '@archinest/core';
import { EmailConnectionManager } from './connection-manager.js';

export class EmailConnectionPool {
  private readonly idle: EmailConnectionManager[];
  private readonly waiting: ((connection: EmailConnectionManager) => void)[] = [];

  constructor(private readonly config: EmailConfigSection) {
    this.idle = Array.from({ length: config.POOL.SIZE }, () => new EmailConnectionManager(config));
  }

  get idleConnections(): readonly EmailConnectionManager[] {
    return this.idle;
  }

  async getConnection(): Promise<EmailConnectionManager> {
    const connection = this.idle.shift() ?? (await this.waitForSlot());
    try {
      await connection.refreshIfNeeded();
    } catch (error) {
      this.release(connection);
      throw error;
    }
    return connection;
  }

  returnConnection(connection: EmailConnectionManager): void {
    connection.lastUsed = Date.now();
    this.release(connection);
  }

  async close(): Promise<void> {
    await Promise.all(this.idle.map((connection) => connection.disconnect()));
  }

  private release(connection: EmailConnectionManager): void {
    const next = this.waiting.shift();
    if (next === undefined) this.idle.push(connection);
    else next(connection);
  }

  private waitForSlot(): Promise<EmailConnectionManager> {
    return new Promise((resolve, reject) => {
      const take = (connection: EmailConnectionManager): void => {
        clearTimeout(timer);
        resolve(connection);
      };
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(take), 1);
        reject(new UnavailableError({ resourceType: 'SMTP' }));
      }, this.config.POOL.CONNECTION_TIMEOUT * 1000);
      this.waiting.push(take);
    });
  }
}
