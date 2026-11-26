import type { OnApplicationShutdown } from '@nestjs/common';
import type { DataSource } from 'typeorm';

export interface TypeOrmSettings {
  countThreshold?: number;
  maxItems?: number;
}

export class TypeOrmService implements OnApplicationShutdown {
  constructor(
    readonly dataSource: DataSource,
    readonly settings: TypeOrmSettings = {},
  ) {}

  async connect(): Promise<void> {
    if (!this.dataSource.isInitialized) await this.dataSource.initialize();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.dataSource.isInitialized) await this.dataSource.destroy();
  }
}
