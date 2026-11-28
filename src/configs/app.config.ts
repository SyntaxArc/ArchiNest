import { BaseConfig, EnvironmentType, TypeOrmConfigSection } from '@archinest/core';
import { CacheConfigSection } from './cache.section.js';
import { PersistenceConfigSection } from './persistence.section.js';

export class AppConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
  PERSISTENCE = new PersistenceConfigSection();
  CACHE = new CacheConfigSection();

  override customize(): void {
    this.HTTP.PROJECT_NAME = 'archinest-starter';
    this.HTTP.RELOAD = this.APP.ENVIRONMENT === EnvironmentType.Local;
  }
}
