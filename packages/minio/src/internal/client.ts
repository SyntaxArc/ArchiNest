import { readFileSync } from 'node:fs';
import { Agent as HttpAgent } from 'node:http';
import type { AgentOptions } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import type { AgentOptions as HttpsAgentOptions } from 'node:https';
import { Logger } from '@nestjs/common';
import type { S3ClientConfig } from '@aws-sdk/client-s3';
import { loadSharedConfigFiles } from '@smithy/core/config';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { BaseError, InternalError } from '@archinest/core';
import type { MinioConfigSection, MinioProxies } from '@archinest/core';
import { invalidArgument } from './arguments.js';
import { caBundle, proxiesFor, regionOf, usesPathStyle } from './environment.js';

const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface ResolvedClient {
  options: S3ClientConfig;
  http: AgentOptions;
  https: HttpsAgentOptions;
}

export function resolveEndpoint(config: MinioConfigSection): string {
  const endpoint = config.ENDPOINT;
  if (endpoint === '') throw invalidArgument('endpoint');
  const hasScheme = endpoint.includes('://');
  const secure = config.USE_SSL ?? config.SECURE;
  let url: URL;
  try {
    url = new URL(hasScheme ? endpoint : `${secure ? 'https' : 'http'}://${endpoint}`);
  } catch {
    throw invalidArgument('endpoint');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.host === '') throw invalidArgument('endpoint');
  const logger = new Logger('MinioAdapter');
  if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    logger.warn(`MinIO endpoint ${url.hostname} is not using TLS; credentials are sent in clear text`);
  }
  if (!config.VERIFY_SSL) logger.warn('MinIO VERIFY_SSL is disabled; server certificates are not verified');
  const authority = hasScheme ? url.host : endpoint.replace(/\/+$/, '');
  const path = hasScheme ? url.pathname.replace(/\/+$/, '') : '';
  return `${url.protocol}//${authority}${path}`;
}

function tlsOptions(config: MinioConfigSection): HttpsAgentOptions {
  const options: HttpsAgentOptions = { rejectUnauthorized: config.VERIFY_SSL };
  const ca = caBundle(config);
  if (config.VERIFY_SSL && ca !== '') options.ca = readFileSync(ca);
  if (config.CLIENT_CERT !== '') {
    options.cert = readFileSync(config.CLIENT_CERT);
    options.key = readFileSync(config.CLIENT_KEY === '' ? config.CLIENT_CERT : config.CLIENT_KEY);
  }
  return options;
}

function proxyTlsOptions(config: MinioConfigSection): HttpsAgentOptions {
  const { proxy_ca_bundle: ca, proxy_client_cert: cert } = config.PROXIES_CONFIG;
  return {
    ...(ca === '' ? {} : { ca: readFileSync(ca) }),
    ...(cert === '' ? {} : { cert: readFileSync(cert), key: readFileSync(cert) }),
  };
}

interface ProbedSocket {
  setKeepAlive(enable: boolean, initialDelay: number, interval: number, count: number): void;
}

function probeDelay(config: MinioConfigSection): AgentOptions {
  if (config.TCP_KEEPALIVE !== true || config.TCP_KEEPALIVE_IDLE === undefined) return {};
  return { keepAliveMsecs: config.TCP_KEEPALIVE_IDLE * 1000 };
}

function keepingAlive<T extends HttpAgent>(agent: T, config: MinioConfigSection): T {
  if (config.TCP_KEEPALIVE === true) {
    const idle = (config.TCP_KEEPALIVE_IDLE ?? 0) * 1000;
    const interval = (config.TCP_KEEPALIVE_INTERVAL ?? 0) * 1000;
    const count = config.TCP_KEEPALIVE_COUNT ?? 0;
    agent.on('free', (socket: ProbedSocket) => socket.setKeepAlive(true, idle, interval, count));
  }
  return agent;
}

function secureAgent(config: MinioConfigSection, proxy: string, https: HttpsAgentOptions): HttpsAgent {
  if (proxy === '') return new HttpsAgent(https);
  const { proxy_use_forwarding_for_https: isForwarding } = config.PROXIES_CONFIG;
  if (isForwarding && new URL(proxy).protocol === 'https:') {
    const { maxSockets, keepAlive } = https;
    const forwarding = { maxSockets, keepAlive, ...probeDelay(config), ...proxyTlsOptions(config) };
    return new HttpProxyAgent(proxy, forwarding) as unknown as HttpsAgent;
  }
  return new HttpsProxyAgent(proxy, { ...https, ...proxyTlsOptions(config) }) as unknown as HttpsAgent;
}

function requestHandler(
  config: MinioConfigSection,
  proxies: MinioProxies,
  http: AgentOptions,
  https: HttpsAgentOptions,
): NodeHttpHandler {
  const httpAgent =
    proxies.http === '' ? new HttpAgent(http) : new HttpProxyAgent(proxies.http, { ...http, ...proxyTlsOptions(config) });
  return new NodeHttpHandler({
    connectionTimeout: config.CONNECT_TIMEOUT * 1000,
    socketTimeout: config.READ_TIMEOUT * 1000,
    httpAgent: keepingAlive(httpAgent, config),
    httpsAgent: keepingAlive(secureAgent(config, proxies.https, https), config),
  });
}

function checksum(mode: MinioConfigSection['REQUEST_CHECKSUM_CALCULATION']): 'WHEN_SUPPORTED' | 'WHEN_REQUIRED' | undefined {
  if (mode === '') return undefined;
  return mode === 'when_required' ? 'WHEN_REQUIRED' : 'WHEN_SUPPORTED';
}

export function buildClient(config: MinioConfigSection): ResolvedClient {
  const endpoint = resolveEndpoint(config);
  try {
    const http: AgentOptions = { keepAlive: true, maxSockets: config.MAX_POOL_CONNECTIONS, ...probeDelay(config) };
    const https: HttpsAgentOptions = { ...http, ...tlsOptions(config) };
    const options: S3ClientConfig = {
      endpoint,
      region: regionOf(config),
      forcePathStyle: usesPathStyle(config, endpoint),
      maxAttempts: config.RETRIES_MAX_ATTEMPTS + 1,
      retryMode: config.RETRIES_MODE === 'adaptive' ? 'adaptive' : 'standard',
      requestHandler: requestHandler(config, proxiesFor(config, endpoint), http, https),
    };
    const requestChecksumCalculation = checksum(config.REQUEST_CHECKSUM_CALCULATION);
    if (requestChecksumCalculation !== undefined) options.requestChecksumCalculation = requestChecksumCalculation;
    const responseChecksumValidation = checksum(config.RESPONSE_CHECKSUM_VALIDATION);
    if (responseChecksumValidation !== undefined) options.responseChecksumValidation = responseChecksumValidation;
    if (config.USER_AGENT_EXTRA !== '') options.customUserAgent = config.USER_AGENT_EXTRA;
    if (config.PROFILE_NAME !== '') options.profile = config.PROFILE_NAME;
    if (config.ACCESS_KEY !== '') {
      options.credentials = {
        accessKeyId: config.ACCESS_KEY,
        secretAccessKey: config.SECRET_KEY,
        ...(config.SESSION_TOKEN === '' ? {} : { sessionToken: config.SESSION_TOKEN }),
      };
    }
    return { options, http, https };
  } catch (error) {
    if (error instanceof BaseError) throw error;
    throw new InternalError({ component: SERVICE_COMPONENT }, { cause: error });
  }
}

const SERVICE_COMPONENT = 'S3';

export async function assertProfileExists(profile: string): Promise<void> {
  if (profile === '') return;
  const files = await loadSharedConfigFiles({ ignoreCache: true });
  if (files.configFile[profile] === undefined && files.credentialsFile[profile] === undefined) {
    throw new InternalError({ component: SERVICE_COMPONENT, profile });
  }
}
