import {
  AppConfigSection,
  HttpConfigSection,
  LoggingConfigSection,
  PostgresConfigSection,
} from './sections/index.js';

export abstract class BaseConfig {
  APP = new AppConfigSection();
  HTTP = new HttpConfigSection();
  POSTGRES = new PostgresConfigSection();
  LOGGING = new LoggingConfigSection();

  customize(): void {}
}
