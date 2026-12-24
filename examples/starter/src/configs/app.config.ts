import { BaseConfig, LanguageType } from '@archinest/core';
import { CacheConfigSection } from './cache.section.js';
import { PersistenceConfigSection } from './persistence.section.js';

export class AppConfig extends BaseConfig {
  override APP_NAME = 'archinest-starter';
  override LANGUAGE = LanguageType.En;
  PERSISTENCE = new PersistenceConfigSection();
  CACHE = new CacheConfigSection();
}
