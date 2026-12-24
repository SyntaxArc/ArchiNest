import { ConfigurationError } from '../models/errors/index.js';
import { useRuntimeSettings } from '../models/runtime-settings.js';
import { LanguageType } from '../models/types/language.type.js';
import { readSecretFiles, readSettings } from './config-sources.js';
import type { ConfigSources } from './config-sources.js';
import type { EnvSource } from './config-tree.js';
import { loadEnv } from './env-loader.js';
import { EnvironmentType } from './environment-type.js';
import { fillCountThresholds } from './sections/count-threshold.js';
import {
  AuthConfigSection,
  DatetimeConfigSection,
  ElasticsearchConfigSection,
  EmailConfigSection,
  FileConfigSection,
  GrpcConfigSection,
  GrpcRateLimitConfigSection,
  HttpConfigSection,
  KafkaConfigSection,
  KeycloakConfigSection,
  LoggingConfigSection,
  MinioConfigSection,
  MySQLConfigSection,
  OtelConfigSection,
  PaginationConfigSection,
  ParsianShaparakConfigSection,
  PostgresConfigSection,
  RedisConfigSection,
  SQLiteConfigSection,
  SamanShaparakConfigSection,
  ScyllaDBConfigSection,
  StarRocksConfigSection,
  TemporalConfigSection,
  VaultConfigSection,
} from './sections/index.js';
import { PLACEHOLDER_ISSUER } from './sections/auth.section.js';
import { PLACEHOLDER_PROJECT_NAME } from './sections/http.section.js';
import { isVaultEnabled, loadVaultSecrets } from './vault/vault.source.js';

export type ConfigClass<T extends BaseConfig> = (new () => T) & { readonly sources: ConfigSources };

const loaded = new WeakSet<BaseConfig>();
let globalInstance: BaseConfig | undefined;

function fillFromAppSettings(config: BaseConfig): void {
  const { APP_NAME, AUTH, ENVIRONMENT, HTTP, OTEL, PAGINATION, TEMPORAL } = config;
  if (OTEL.ENVIRONMENT === '') OTEL.ENVIRONMENT = ENVIRONMENT;
  if (APP_NAME !== '') {
    if (OTEL.SERVICE_NAME === '') OTEL.SERVICE_NAME = APP_NAME;
    if (HTTP.PROJECT_NAME === PLACEHOLDER_PROJECT_NAME) HTTP.PROJECT_NAME = APP_NAME;
    if (AUTH.JWT.ISSUER === PLACEHOLDER_ISSUER) AUTH.JWT.ISSUER = APP_NAME;
    if (TEMPORAL.CLIENT_IDENTITY === '') TEMPORAL.CLIENT_IDENTITY = APP_NAME;
  }
  fillCountThresholds(config, PAGINATION.MAX_ITEMS);
}

function apply<T extends BaseConfig>(config: T, settings: EnvSource): T {
  loadEnv(config, settings);
  config.customize();
  fillFromAppSettings(config);
  loaded.add(config);
  return config;
}

function readSync<T extends BaseConfig>(config: T, sources: ConfigSources): T {
  const settings = { ...readSettings(config, sources), ...readSecretFiles(sources.secretsDir) };
  if (!isVaultEnabled(settings)) return apply(config, settings);
  const message = 'VAULT__ENABLED is true and Vault is read over the network: use await AppConfig.loadAsync() or ConfigModule.forRoot(AppConfig)';
  throw new ConfigurationError({ operation: 'vault_settings' }, { message });
}

export function readConfig<T extends BaseConfig>(ConfigType: ConfigClass<T>, overrides: ConfigSources = {}): T | Promise<T> {
  const config = new ConfigType();
  const sources = { ...ConfigType.sources, ...overrides };
  const settings = readSettings(config, sources);
  const secrets = readSecretFiles(sources.secretsDir);
  if (!isVaultEnabled({ ...settings, ...secrets })) return apply(config, { ...settings, ...secrets });
  return loadVaultSecrets({ ...settings, ...secrets }).then((vault) => apply(config, { ...settings, ...vault, ...secrets }));
}

export class BaseConfig {
  static readonly sources: ConfigSources = {};

  APP_NAME = '';
  ENVIRONMENT: EnvironmentType = EnvironmentType.Local;
  LANGUAGE: LanguageType = LanguageType.Fa;
  AUTH = new AuthConfigSection();
  DATETIME = new DatetimeConfigSection();
  ELASTIC = new ElasticsearchConfigSection();
  EMAIL = new EmailConfigSection();
  FILE = new FileConfigSection();
  GRPC = new GrpcConfigSection();
  GRPC_RATE_LIMIT = new GrpcRateLimitConfigSection();
  HTTP = new HttpConfigSection();
  KAFKA = new KafkaConfigSection();
  KEYCLOAK = new KeycloakConfigSection();
  LOGGING = new LoggingConfigSection();
  MINIO = new MinioConfigSection();
  MYSQL = new MySQLConfigSection();
  OTEL = new OtelConfigSection();
  PAGINATION = new PaginationConfigSection();
  PARSIAN_SHAPARAK = new ParsianShaparakConfigSection();
  POSTGRES = new PostgresConfigSection();
  REDIS = new RedisConfigSection();
  SAMAN_SHAPARAK = new SamanShaparakConfigSection();
  SCYLLADB = new ScyllaDBConfigSection();
  SQLITE = new SQLiteConfigSection();
  STARROCKS = new StarRocksConfigSection();
  TEMPORAL = new TemporalConfigSection();
  VAULT = new VaultConfigSection();

  static load<T extends BaseConfig>(this: ConfigClass<T>, sources: ConfigSources = {}): T {
    return readSync(new this(), { ...this.sources, ...sources });
  }

  static async loadAsync<T extends BaseConfig>(this: ConfigClass<T>, sources: ConfigSources = {}): Promise<T> {
    return readConfig(this, sources);
  }

  static setGlobal<T extends BaseConfig>(config: T): T {
    if (!loaded.has(config)) readSync(config, (config.constructor as ConfigClass<T>).sources);
    globalInstance = config;
    useRuntimeSettings(config);
    return config;
  }

  static globalConfig<T extends BaseConfig>(this: new () => T): T {
    if (globalInstance === undefined) {
      throw new ConfigurationError(
        { operation: 'global_config' },
        { message: 'You should set global configs with BaseConfig.setGlobal(new AppConfig()) or ConfigModule.forRoot(AppConfig)' },
      );
    }
    if (!(globalInstance instanceof this)) {
      throw new ConfigurationError(
        { operation: 'global_config' },
        { message: `The global config is a ${globalInstance.constructor.name}, not a ${this.name}` },
      );
    }
    return globalInstance;
  }

  static clearGlobal(): void {
    globalInstance = undefined;
    useRuntimeSettings(undefined);
  }

  customize(): void {}

  validate(): string[] {
    const issues: string[] = [];
    const environments: string[] = Object.values(EnvironmentType);
    if (!environments.includes(this.ENVIRONMENT)) issues.push(`ENVIRONMENT must be one of ${environments.join(', ')}`);
    const languages: string[] = Object.values(LanguageType);
    if (!languages.includes(this.LANGUAGE)) issues.push(`LANGUAGE must be one of ${languages.join(', ')}`);
    return issues;
  }
}
