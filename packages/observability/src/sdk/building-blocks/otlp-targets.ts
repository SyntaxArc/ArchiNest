import { OtlpProtocol } from '@archinest/core';
import type { OtelConfigSection } from '@archinest/core';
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

export const SIGNAL_PREFIXES = { traces: 'TRACES', metrics: 'METRICS', logs: 'LOGS' } as const;

const SENTRY_SIGNALS: ReadonlySet<Signal> = new Set<Signal>(['traces', 'logs']);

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

function apmHeaders(config: OtelConfigSection): Record<string, string> {
  if (config.APM_API_KEY !== '') return { Authorization: `ApiKey ${config.APM_API_KEY}` };
  if (config.APM_SECRET_TOKEN !== '') return { Authorization: `Bearer ${config.APM_SECRET_TOKEN}` };
  return {};
}

function signalHeaders(config: OtelConfigSection, signal: Signal): Record<string, string> {
  const specific = config[`${SIGNAL_PREFIXES[signal]}_HEADERS`];
  return { ...(Object.keys(specific).length > 0 ? specific : config.OTLP_HEADERS) };
}

function signalEndpoint(config: OtelConfigSection, signal: Signal): string {
  switch (signal) {
    case 'traces':
      return config.TRACES_ENDPOINT;
    case 'metrics':
      return config.METRICS_ENDPOINT;
    case 'logs':
      return config.LOGS_ENDPOINT;
  }
}

export function resolveOtlpTarget(config: OtelConfigSection, signal: Signal): OtlpTarget | undefined {
  const shared = signalHeaders(config, signal);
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
