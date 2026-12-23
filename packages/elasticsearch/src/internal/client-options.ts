import { readFileSync } from 'node:fs';
import type { ConnectionOptions } from 'node:tls';
import { Logger } from '@nestjs/common';
import type { ClientOptions } from '@elastic/elasticsearch';
import { ConfigurationError } from '@archinest/core';
import type { ElasticsearchConfigSection } from '@archinest/core';
import { configuredConnectionPool, configuredTransport } from './transport.js';

const TLS_VERSIONS = { TLSv1_2: 'TLSv1.2', TLSv1_3: 'TLSv1.3' } as const;

function warnInsecureTransport(config: ElasticsearchConfigSection): void {
  const { API_KEY, USER_NAME, BEARER } = config.AUTH;
  const logger = new Logger('Elasticsearch');
  if (API_KEY !== '' || USER_NAME !== '' || BEARER !== '') {
    if (config.CLOUD_ID === '' && config.HOSTS.some((host) => host.toLowerCase().startsWith('http://'))) {
      logger.warn('Elasticsearch credentials are sent over plaintext http://; use https:// hosts.');
    }
    if (!config.TLS.VERIFY_CERTS) {
      logger.warn('Elasticsearch credentials are sent with TLS.VERIFY_CERTS disabled; enable certificate checks.');
    }
  }
  const { ON_START, BEFORE_REQUESTS, ON_NODE_FAILURE } = config.SNIFFING;
  const [first] = config.HOSTS;
  if ((ON_START || BEFORE_REQUESTS || ON_NODE_FAILURE) && config.HOSTS.length === 1 && !first?.includes('localhost')) {
    logger.warn('Sniffing may bypass load balancers or proxies, ensure this is intended.');
  }
}

function tlsOptions(config: ElasticsearchConfigSection): ConnectionOptions {
  const { CA_CERTS, CLIENT_CERT, CLIENT_KEY, VERIFY_CERTS, VERSION } = config.TLS;
  const options: ConnectionOptions = { rejectUnauthorized: VERIFY_CERTS };
  try {
    if (CA_CERTS !== '') options.ca = readFileSync(CA_CERTS);
    if (CLIENT_CERT !== '') options.cert = readFileSync(CLIENT_CERT);
    if (CLIENT_KEY !== '') options.key = readFileSync(CLIENT_KEY);
  } catch (error) {
    throw new ConfigurationError({ operation: 'elasticsearch_tls', reason: 'unreadable_file' }, { cause: error });
  }
  if (VERSION !== '') {
    options.minVersion = TLS_VERSIONS[VERSION];
    options.maxVersion = TLS_VERSIONS[VERSION];
  }
  return options;
}

function authOptions(config: ElasticsearchConfigSection): ClientOptions['auth'] {
  const { API_KEY, API_SECRET, USER_NAME, PASSWORD, BEARER } = config.AUTH;
  if (API_KEY !== '') return { apiKey: { id: API_KEY, api_key: API_SECRET } };
  if (USER_NAME !== '') return { username: USER_NAME, password: PASSWORD };
  return BEARER === '' ? undefined : { bearer: BEARER };
}

function randomNode<T>(nodes: T[]): T {
  return nodes[Math.floor(Math.random() * nodes.length)] as T;
}

export function clientOptions(config: ElasticsearchConfigSection): ClientOptions {
  const issues = config.validate();
  if (issues.length > 0) throw new ConfigurationError({ operation: 'elasticsearch_validate', issues });
  warnInsecureTransport(config);
  const { SNIFFING, REQUEST_TIMEOUT, TLS } = config;
  const auth = authOptions(config);
  const headers = { ...config.HEADERS, ...(config.OPAQUE_ID === '' ? {} : { 'x-opaque-id': config.OPAQUE_ID }) };
  const secure = config.CLOUD_ID !== '' || config.HOSTS.some((host) => host.toLowerCase().startsWith('https://'));
  return {
    ...(config.CLOUD_ID === ''
      ? {
          nodes: [...config.HOSTS],
          sniffOnStart: SNIFFING.ON_START,
          sniffOnConnectionFault: SNIFFING.ON_NODE_FAILURE,
          sniffInterval: SNIFFING.BEFORE_REQUESTS ? SNIFFING.MIN_DELAY * 1000 : false,
        }
      : { cloud: { id: config.CLOUD_ID } }),
    Transport: configuredTransport(config),
    ConnectionPool: configuredConnectionPool(config),
    maxRetries: config.RETRY.MAX_RETRIES,
    compression: config.HTTP_COMPRESS,
    ...(REQUEST_TIMEOUT === undefined ? {} : { requestTimeout: REQUEST_TIMEOUT * 1000 }),
    agent: { connections: config.CONNECTIONS_PER_NODE },
    headers,
    ...(auth === undefined ? {} : { auth }),
    ...(secure ? { tls: tlsOptions(config) } : {}),
    ...(TLS.ASSERT_FINGERPRINT === '' ? {} : { caFingerprint: TLS.ASSERT_FINGERPRINT }),
    ...(config.NODE_SELECTOR_CLASS === 'random' ? { nodeSelector: randomNode } : {}),
  };
}
