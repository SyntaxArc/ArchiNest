import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { Transactional, TypeOrmConfigSection, buildConfig } from '@archinest/core';
import { NestFactory } from '@nestjs/core';
import { TypeOrmAdapter, TypeOrmModule } from '@archinest/postgres-typeorm';
import { Widget } from './widget.entity.js';

class AppConfig {
  POSTGRES = new TypeOrmConfigSection();
  customize(): void {}
}

@Injectable()
class WidgetLogic {
  constructor(private readonly db: TypeOrmAdapter) {}

  @Transactional()
  async addTwo(fail: boolean): Promise<void> {
    await this.db.create(Object.assign(new Widget(), { label: 'one' }));
    await this.inner();
    if (fail) throw new Error('rolled back');
  }

  @Transactional()
  async inner(): Promise<void> {
    await this.db.create(Object.assign(new Widget(), { label: 'two' }));
  }

  count(): Promise<number> {
    return this.db.repository(Widget).count();
  }
}

@Module({
  imports: [TypeOrmModule.forRoot({ config: buildConfig(AppConfig).POSTGRES, entities: [Widget] })],
  providers: [WidgetLogic],
})
class AppModule {}

const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
const logic = app.get(WidgetLogic);
await logic.addTwo(false);
await logic.addTwo(true).catch(() => undefined);
const total = await logic.count();
await app.close();
if (total !== 2) throw new Error(`expected 2 rows, got ${total}`);
console.log('esm ok');
