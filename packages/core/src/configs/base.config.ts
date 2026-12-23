import {
  AppConfigSection,
  AuthConfigSection,
  DatetimeConfigSection,
  FileConfigSection,
  HttpConfigSection,
  KeycloakConfigSection,
  LoggingConfigSection,
  OtelConfigSection,
  PostgresConfigSection,
  RedisConfigSection,
} from './sections/index.js';

export abstract class BaseConfig {
  APP = new AppConfigSection();
  HTTP = new HttpConfigSection();
  POSTGRES = new PostgresConfigSection();
  LOGGING = new LoggingConfigSection();
  KEYCLOAK = new KeycloakConfigSection();
  AUTH = new AuthConfigSection();
  REDIS = new RedisConfigSection();
  OTEL = new OtelConfigSection();
  FILE = new FileConfigSection();
  DATETIME = new DatetimeConfigSection();

  customize(): void {}
}
