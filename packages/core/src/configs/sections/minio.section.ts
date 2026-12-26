import { atLeast, defineOptionalBoolean, defineOptionalNumber, hideFields } from './section-fields.js';

export type MinioAddressingStyle = 'auto' | 'path' | 'virtual';
export type MinioRetryMode = 'legacy' | 'standard' | 'adaptive';
export type MinioChecksumMode = '' | 'when_supported' | 'when_required';

export interface MinioProxies {
  http: string;
  https: string;
}

export interface MinioProxiesConfig {
  proxy_ca_bundle: string;
  proxy_client_cert: string;
  proxy_use_forwarding_for_https: boolean;
}

const CHECKSUM_MODES: readonly string[] = ['', 'when_supported', 'when_required'];

export class MinioConfigSection {
  ENDPOINT = '';
  ACCESS_KEY = '';
  SECRET_KEY = '';
  SECURE = false;
  SESSION_TOKEN = '';
  REGION = '';
  ADDRESSING_STYLE: MinioAddressingStyle = 'auto';
  SIGNATURE_VERSION = 's3v4';
  CONNECT_TIMEOUT = 60;
  READ_TIMEOUT = 60;
  MAX_POOL_CONNECTIONS = 10;
  RETRIES_MAX_ATTEMPTS = 3;
  RETRIES_MODE: MinioRetryMode = 'standard';
  USE_SSL: boolean | undefined = undefined;
  VERIFY_SSL = true;
  CA_BUNDLE = '';
  REQUEST_CHECKSUM_CALCULATION: MinioChecksumMode = '';
  RESPONSE_CHECKSUM_VALIDATION: MinioChecksumMode = '';
  CLIENT_CERT = '';
  CLIENT_KEY = '';
  PROXIES: MinioProxies = { http: '', https: '' };
  PROXIES_CONFIG: MinioProxiesConfig = { proxy_ca_bundle: '', proxy_client_cert: '', proxy_use_forwarding_for_https: false };
  TCP_KEEPALIVE: boolean | undefined = undefined;
  declare TCP_KEEPALIVE_IDLE: number | undefined;
  declare TCP_KEEPALIVE_INTERVAL: number | undefined;
  declare TCP_KEEPALIVE_COUNT: number | undefined;
  USER_AGENT_EXTRA = '';
  PROFILE_NAME = '';

  constructor() {
    hideFields(this, ['ACCESS_KEY', 'SECRET_KEY', 'SESSION_TOKEN', 'PROXIES']);
    defineOptionalBoolean(this, 'USE_SSL');
    defineOptionalBoolean(this, 'TCP_KEEPALIVE');
    defineOptionalNumber(this, 'TCP_KEEPALIVE_IDLE');
    defineOptionalNumber(this, 'TCP_KEEPALIVE_INTERVAL');
    defineOptionalNumber(this, 'TCP_KEEPALIVE_COUNT');
  }

  validate(): string[] {
    const issues: string[] = [];
    if (!['auto', 'path', 'virtual'].includes(this.ADDRESSING_STYLE)) {
      issues.push('MINIO__ADDRESSING_STYLE must be auto, path or virtual');
    }
    if ((this.ACCESS_KEY === '') !== (this.SECRET_KEY === '')) {
      issues.push('MINIO__ACCESS_KEY and MINIO__SECRET_KEY must be set together');
    }
    if (this.SIGNATURE_VERSION !== 's3v4') issues.push('MINIO__SIGNATURE_VERSION must be s3v4');
    if (!['legacy', 'standard', 'adaptive'].includes(this.RETRIES_MODE)) {
      issues.push('MINIO__RETRIES_MODE must be legacy, standard or adaptive');
    }
    if (!(this.CONNECT_TIMEOUT > 0)) issues.push('MINIO__CONNECT_TIMEOUT must be greater than 0');
    if (!(this.READ_TIMEOUT > 0)) issues.push('MINIO__READ_TIMEOUT must be greater than 0');
    if (!Number.isInteger(this.MAX_POOL_CONNECTIONS) || this.MAX_POOL_CONNECTIONS < 1) {
      issues.push('MINIO__MAX_POOL_CONNECTIONS must be a positive integer');
    }
    if (!Number.isInteger(this.RETRIES_MAX_ATTEMPTS) || this.RETRIES_MAX_ATTEMPTS < 0) {
      issues.push('MINIO__RETRIES_MAX_ATTEMPTS must be a non-negative integer');
    }
    for (const field of ['REQUEST_CHECKSUM_CALCULATION', 'RESPONSE_CHECKSUM_VALIDATION'] as const) {
      if (!CHECKSUM_MODES.includes(this[field])) issues.push(`MINIO__${field} must be when_supported or when_required`);
    }
    for (const field of ['USE_SSL', 'TCP_KEEPALIVE'] as const) {
      const value: unknown = this[field];
      if (value !== undefined && typeof value !== 'boolean') issues.push(`MINIO__${field} must be a boolean`);
    }
    issues.push(...atLeast('MINIO', this, { TCP_KEEPALIVE_IDLE: 1, TCP_KEEPALIVE_INTERVAL: 1, TCP_KEEPALIVE_COUNT: 1 }));
    return issues;
  }
}
