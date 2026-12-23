import {
  AppConfigSection,
  AuthConfigSection,
  ElasticsearchConfigSection,
  EmailConfigSection,
  HttpConfigSection,
  KafkaConfigSection,
  KeycloakConfigSection,
  LoggingConfigSection,
  MinioConfigSection,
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
  MINIO = new MinioConfigSection();
  KAFKA = new KafkaConfigSection();
  EMAIL = new EmailConfigSection();
  ELASTIC = new ElasticsearchConfigSection();

  customize(): void {}
}
