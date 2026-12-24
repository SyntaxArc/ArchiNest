import type { ConnectionOptions } from 'node:tls';
import { defineNumberList, defineOptionalNumber, hideFields } from './section-fields.js';

export type ElasticsearchNodeSelector = 'round_robin' | 'random';
export type ElasticsearchTlsVersion = '' | 'TLSv1_2' | 'TLSv1_3';

const DEFAULT_RETRY_BACKOFF_CAP = 30;

export class ElasticsearchAuthConfigSection {
  USER_NAME = '';
  PASSWORD = '';
  API_KEY = '';
  API_SECRET = '';
  BEARER = '';

  constructor() {
    hideFields(this, ['PASSWORD', 'API_SECRET', 'BEARER']);
  }
}

export class ElasticsearchTlsConfigSection {
  CA_CERTS = '';
  ASSERT_FINGERPRINT = '';
  VERIFY_CERTS = true;
  CLIENT_CERT = '';
  CLIENT_KEY = '';
  VERSION: ElasticsearchTlsVersion = '';
  CONTEXT: ConnectionOptions | undefined = undefined;

  constructor() {
    hideFields<ElasticsearchTlsConfigSection>(this, ['CONTEXT']);
  }
}

export class ElasticsearchRetryConfigSection {
  MAX_RETRIES = 1;
  ON_TIMEOUT = true;
  ON_STATUS: number[] = [429, 502, 503, 504];
  BACKOFF_BASE: number | undefined = undefined;
  BACKOFF_CAP: number | undefined = undefined;

  constructor() {
    defineNumberList(this, 'ON_STATUS');
    defineOptionalNumber(this, 'BACKOFF_BASE');
    defineOptionalNumber(this, 'BACKOFF_CAP');
  }

  get effectiveBackoffCap(): number | undefined {
    if (this.BACKOFF_CAP !== undefined || this.BACKOFF_BASE === undefined) return this.BACKOFF_CAP;
    return Math.max(this.BACKOFF_BASE, DEFAULT_RETRY_BACKOFF_CAP);
  }
}

export class ElasticsearchSniffingConfigSection {
  ON_START = false;
  BEFORE_REQUESTS = false;
  ON_NODE_FAILURE = true;
  MIN_DELAY = 60;
}

export class ElasticsearchConfigSection {
  HOSTS: string[] = ['https://localhost:9200'];
  CLOUD_ID = '';
  OPAQUE_ID = '';
  HEADERS: Record<string, string> = {};
  HTTP_COMPRESS = true;
  REQUEST_TIMEOUT: number | undefined = 1;
  IGNORE_STATUS: number[] = [];
  NODE_SELECTOR_CLASS: ElasticsearchNodeSelector = 'round_robin';
  CONNECTIONS_PER_NODE = 10;
  DEAD_NODE_BACKOFF_FACTOR = 1;
  MAX_DEAD_NODE_BACKOFF = 300;
  AUTH = new ElasticsearchAuthConfigSection();
  TLS = new ElasticsearchTlsConfigSection();
  RETRY = new ElasticsearchRetryConfigSection();
  SNIFFING = new ElasticsearchSniffingConfigSection();

  constructor() {
    defineNumberList(this, 'IGNORE_STATUS');
    defineOptionalNumber(this, 'REQUEST_TIMEOUT');
  }

  validate(): string[] {
    return [...this.validateAuth(), ...this.validateTls(), ...this.validateRanges()];
  }

  private validateAuth(): string[] {
    const { USER_NAME, PASSWORD, API_KEY, API_SECRET, BEARER } = this.AUTH;
    const issues: string[] = [];
    if ((API_KEY === '') !== (API_SECRET === '')) issues.push('ELASTIC__AUTH__API_KEY and API_SECRET must be set together');
    if ((USER_NAME === '') !== (PASSWORD === '')) issues.push('ELASTIC__AUTH__USER_NAME and PASSWORD must be set together');
    if (BEARER !== '' && (API_KEY !== '' || USER_NAME !== '')) {
      issues.push('ELASTIC__AUTH__BEARER cannot be combined with an API key or a user name');
    }
    return issues;
  }

  private validateTls(): string[] {
    const { CA_CERTS, ASSERT_FINGERPRINT, VERIFY_CERTS, CLIENT_CERT, CLIENT_KEY, VERSION } = this.TLS;
    const issues: string[] = [];
    if (!VERIFY_CERTS && (CA_CERTS !== '' || ASSERT_FINGERPRINT !== '')) {
      issues.push('ELASTIC__TLS__VERIFY_CERTS=false cannot be combined with CA_CERTS or ASSERT_FINGERPRINT');
    }
    if ((CLIENT_CERT === '') !== (CLIENT_KEY === '')) {
      issues.push('ELASTIC__TLS__CLIENT_CERT and CLIENT_KEY must be set together');
    }
    if (!['', 'TLSv1_2', 'TLSv1_3'].includes(VERSION)) issues.push('ELASTIC__TLS__VERSION must be TLSv1_2 or TLSv1_3');
    return issues;
  }

  private validateRanges(): string[] {
    const issues: string[] = [];
    if (this.HOSTS.length === 0 && this.CLOUD_ID === '') issues.push('ELASTIC__HOSTS must name at least one host');
    if (!['round_robin', 'random'].includes(this.NODE_SELECTOR_CLASS)) {
      issues.push('ELASTIC__NODE_SELECTOR_CLASS must be round_robin or random');
    }
    if (!(this.CONNECTIONS_PER_NODE >= 1)) issues.push('ELASTIC__CONNECTIONS_PER_NODE must be at least 1');
    if (!(this.DEAD_NODE_BACKOFF_FACTOR >= 0)) issues.push('ELASTIC__DEAD_NODE_BACKOFF_FACTOR must not be negative');
    if (!(this.MAX_DEAD_NODE_BACKOFF >= 0)) issues.push('ELASTIC__MAX_DEAD_NODE_BACKOFF must not be negative');
    if (!(this.RETRY.MAX_RETRIES >= 0)) issues.push('ELASTIC__RETRY__MAX_RETRIES must not be negative');
    for (const field of ['BACKOFF_BASE', 'BACKOFF_CAP'] as const) {
      const value = this.RETRY[field];
      if (value !== undefined && !(value > 0)) issues.push(`ELASTIC__RETRY__${field} must be greater than 0`);
    }
    if (!(this.SNIFFING.MIN_DELAY >= 0)) issues.push('ELASTIC__SNIFFING__MIN_DELAY must not be negative');
    return issues;
  }
}
