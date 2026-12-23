import {
  AppConfigSection,
  PaginationConfigSection,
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
  ScyllaDBConfigSection,
  ParsianShaparakConfigSection,
  SamanShaparakConfigSection,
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
  PAGINATION = new PaginationConfigSection();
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
  SCYLLADB = new ScyllaDBConfigSection();
  PARSIAN_SHAPARAK = new ParsianShaparakConfigSection();
  SAMAN_SHAPARAK = new SamanShaparakConfigSection();
  TEMPORAL = new TemporalConfigSection();

  customize(): void {}
}
