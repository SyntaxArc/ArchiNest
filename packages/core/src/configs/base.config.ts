import {
  AppConfigSection,
  AuthConfigSection,
  DatetimeConfigSection,
  FileConfigSection,
  GrpcConfigSection,
  GrpcRateLimitConfigSection,
  HttpConfigSection,
  KafkaConfigSection,
  KeycloakConfigSection,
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
  GRPC = new GrpcConfigSection();
  GRPC_RATE_LIMIT = new GrpcRateLimitConfigSection();
  KAFKA = new KafkaConfigSection();
  VAULT = new VaultConfigSection();

  customize(): void {}
}
