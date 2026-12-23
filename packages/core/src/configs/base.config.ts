import {
  AppConfigSection,
  AuthConfigSection,
  DatetimeConfigSection,
  FileConfigSection,
  GrpcConfigSection,
  GrpcRateLimitConfigSection,
  ElasticsearchConfigSection,
  EmailConfigSection,
  HttpConfigSection,
  KafkaConfigSection,
  KeycloakConfigSection,
  TemporalConfigSection,
  VaultConfigSection,
  LoggingConfigSection,
  MinioConfigSection,
  OtelConfigSection,
  MySQLConfigSection,
  PostgresConfigSection,
  SQLiteConfigSection,
  StarRocksConfigSection,
  RedisConfigSection,
} from './sections/index.js';

export abstract class BaseConfig {
  APP = new AppConfigSection();
  HTTP = new HttpConfigSection();
  POSTGRES = new PostgresConfigSection();
  SQLITE = new SQLiteConfigSection();
  MYSQL = new MySQLConfigSection();
  STARROCKS = new StarRocksConfigSection();
  LOGGING = new LoggingConfigSection();
  KEYCLOAK = new KeycloakConfigSection();
  AUTH = new AuthConfigSection();
  REDIS = new RedisConfigSection();
  OTEL = new OtelConfigSection();
  FILE = new FileConfigSection();
  DATETIME = new DatetimeConfigSection();
  MINIO = new MinioConfigSection();
  KAFKA = new KafkaConfigSection();
  GRPC = new GrpcConfigSection();
  GRPC_RATE_LIMIT = new GrpcRateLimitConfigSection();
  EMAIL = new EmailConfigSection();
  ELASTIC = new ElasticsearchConfigSection();
  VAULT = new VaultConfigSection();
  TEMPORAL = new TemporalConfigSection();

  customize(): void {}
}
