import {
  AppConfigSection,
  AuthConfigSection,
  HttpConfigSection,
  KeycloakConfigSection,
  LoggingConfigSection,
  OtelConfigSection,
  PostgresConfigSection,
} from './sections/index.js';

export abstract class BaseConfig {
  APP = new AppConfigSection();
  HTTP = new HttpConfigSection();
  POSTGRES = new PostgresConfigSection();
  LOGGING = new LoggingConfigSection();
  KEYCLOAK = new KeycloakConfigSection();
  AUTH = new AuthConfigSection();
  OTEL = new OtelConfigSection();

  customize(): void {}
}
