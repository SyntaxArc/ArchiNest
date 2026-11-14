import { OtlpProtocol } from '../configs/observability.section.js';
import type { ObservabilityConfigSection } from '../configs/observability.section.js';

export type Signal = 'traces' | 'metrics' | 'logs';

export interface OtlpTarget {
  signal: Signal;
  url: string;
  protocol: OtlpProtocol;
  headers: Record<string, string>;
  source: 'signal-endpoint' | 'sentry' | 'apm' | 'otlp-endpoint';
}

export interface SentryDsnParts {
  publicKey: string;
  host: string;
  projectId: string;
  origin: string;
}

const SIGNAL_PATHS: Record<Signal, string> = {
  traces: 'v1/traces',
  metrics: 'v1/metrics',
  logs: 'v1/logs',
};

const SENTRY_SIGNALS: ReadonlySet<Signal> = new Set<Signal>(['traces', 'logs']);

export function parsePairs(pairs: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const pair of pairs) {
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const key = pair.slice(0, index).trim();
    if (key === '') continue;
    result[key] = pair.slice(index + 1).trim();
  }
  return result;
}

export function parseSentryDsn(dsn: string): SentryDsnParts {
  const url = new URL(dsn);
  const segments = url.pathname.split('/').filter((segment) => segment !== '');
  const projectId = segments.pop();
  if (url.username === '' || projectId === undefined) {
    throw new TypeError('Sentry DSN must look like https://<key>@<host>/<project>');
  }
  return {
    publicKey: decodeURIComponent(url.username),
    host: url.host,
    projectId,
    origin: `${url.protocol}//${url.host}${segments.length > 0 ? `/${segments.join('/')}` : ''}`,
  };
}

export function sentryOtlpUrl(dsn: string, signal: Signal): string {
  const parts = parseSentryDsn(dsn);
  return `${parts.origin}/api/${parts.projectId}/integration/otlp/${SIGNAL_PATHS[signal]}`;
}

export function sentryAuthHeader(dsn: string): Record<string, string> {
  return { 'x-sentry-auth': `sentry sentry_key=${parseSentryDsn(dsn).publicKey}` };
}

function appendSignalPath(base: string, signal: Signal): string {
  return `${base.replace(/\/+$/, '')}/${SIGNAL_PATHS[signal]}`;
}

function isHttp(protocol: OtlpProtocol): boolean {
  return protocol !== OtlpProtocol.Grpc;
}

function apmHeaders(config: ObservabilityConfigSection): Record<string, string> {
  if (config.APM_API_KEY !== '') return { Authorization: `ApiKey ${config.APM_API_KEY}` };
  if (config.APM_SECRET_TOKEN !== '') return { Authorization: `Bearer ${config.APM_SECRET_TOKEN}` };
  return {};
}

function signalEndpoint(config: ObservabilityConfigSection, signal: Signal): string {
  switch (signal) {
    case 'traces':
      return config.TRACES_ENDPOINT;
    case 'metrics':
      return config.METRICS_ENDPOINT;
    case 'logs':
      return config.LOGS_ENDPOINT;
  }
}

export function resolveOtlpTarget(config: ObservabilityConfigSection, signal: Signal): OtlpTarget | undefined {
  const shared = parsePairs(config.OTLP_HEADERS);
  const explicit = signalEndpoint(config, signal);
  if (explicit !== '') {
    return { signal, url: explicit, protocol: config.PROTOCOL, headers: shared, source: 'signal-endpoint' };
  }
  if (config.SENTRY_DSN !== '' && SENTRY_SIGNALS.has(signal)) {
    return {
      signal,
      url: sentryOtlpUrl(config.SENTRY_DSN, signal),
      protocol: OtlpProtocol.HttpProtobuf,
      headers: { ...shared, ...sentryAuthHeader(config.SENTRY_DSN) },
      source: 'sentry',
    };
  }
  if (config.SENTRY_DSN !== '' && config.APM_SERVER_URL === '') return undefined;
  if (config.APM_SERVER_URL !== '') {
    const protocol = config.PROTOCOL;
    return {
      signal,
      url: isHttp(protocol) ? appendSignalPath(config.APM_SERVER_URL, signal) : config.APM_SERVER_URL,
      protocol,
      headers: { ...shared, ...apmHeaders(config) },
      source: 'apm',
    };
  }
  const protocol = config.PROTOCOL;
  return {
    signal,
    url: isHttp(protocol) ? appendSignalPath(config.OTLP_ENDPOINT, signal) : config.OTLP_ENDPOINT,
    protocol,
    headers: shared,
    source: 'otlp-endpoint',
  };
}
