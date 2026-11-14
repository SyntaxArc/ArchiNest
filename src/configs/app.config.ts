import { BaseConfig, EnvironmentType } from '@archinest/core';
import { KeycloakConfigSection } from '@archinest/keycloak';
import { ObservabilityConfigSection } from '@archinest/observability';
import { TypeOrmConfigSection } from '@archinest/postgres-typeorm';
import { RedisConfigSection } from '@archinest/redis';
import { CacheConfigSection } from './cache.section.js';
import { PersistenceConfigSection } from './persistence.section.js';

export class AppConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
  PERSISTENCE = new PersistenceConfigSection();
  REDIS = new RedisConfigSection();
  CACHE = new CacheConfigSection();
  KEYCLOAK = new KeycloakConfigSection();
  OTEL = new ObservabilityConfigSection();

  override customize(): void {
    this.HTTP.PROJECT_NAME = 'archinest-starter';
    this.HTTP.RELOAD = this.APP.ENVIRONMENT === EnvironmentType.Local;
  }
}
