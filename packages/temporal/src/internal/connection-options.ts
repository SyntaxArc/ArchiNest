import { readFileSync } from 'node:fs';
import { defaultGrpcRetryOptions, makeGrpcRetryInterceptor, type ConnectionOptions } from '@temporalio/client';
import { InvalidArgumentError } from '@archinest/core';
import type { TemporalConfigSection } from '@archinest/core';
import { errorTypeOf } from './error-mapping.js';

const GZIP = 2;
const NO_COMPRESSION = 0;

export function connectionOptions(config: TemporalConfigSection): ConnectionOptions {
  const options: ConnectionOptions = {
    address: `${config.HOST}:${config.PORT}`,
    channelArgs: channelArgs(config),
    interceptors: [
      makeGrpcRetryInterceptor(
        defaultGrpcRetryOptions({
          maxAttempts: config.CLIENT_RETRY.MAX_RETRIES + 1,
          initialIntervalMs: () => config.CLIENT_RETRY.INITIAL_INTERVAL_MS,
          maxIntervalMs: () => config.CLIENT_RETRY.MAX_INTERVAL_MS,
        }),
      ),
    ],
  };
  const tls = tlsOption(config);
  if (tls !== undefined) options.tls = tls;
  if (config.API_KEY !== '') options.apiKey = config.API_KEY;
  if (Object.keys(config.RPC_METADATA).length > 0) options.metadata = { ...config.RPC_METADATA };
  if (config.CONNECT_TIMEOUT !== undefined) options.connectTimeout = config.CONNECT_TIMEOUT * 1000;
  return options;
}

export function channelArgs(config: TemporalConfigSection): Record<string, string | number> {
  const args: Record<string, string | number> = {
    'grpc.keepalive_time_ms': config.KEEP_ALIVE.INTERVAL_MS,
    'grpc.keepalive_timeout_ms': config.KEEP_ALIVE.TIMEOUT_MS,
  };
  if (config.GRPC_COMPRESSION !== '') {
    args['grpc.default_compression_algorithm'] = config.GRPC_COMPRESSION === 'gzip' ? GZIP : NO_COMPRESSION;
  }
  return args;
}

export function tlsOption(config: TemporalConfigSection): ConnectionOptions['tls'] {
  const { IS_ENABLED, CA_CERT, CLIENT_CERT, CLIENT_KEY, SERVER_NAME } = config.TLS;
  if (IS_ENABLED === false) return false;
  if (CA_CERT === '' && CLIENT_CERT === '' && SERVER_NAME === '') return IS_ENABLED;
  return {
    ...(SERVER_NAME === '' ? {} : { serverNameOverride: SERVER_NAME }),
    ...(CA_CERT === '' ? {} : { serverRootCACertificate: readTlsFile(CA_CERT) }),
    ...(CLIENT_CERT === '' ? {} : { clientCertPair: { crt: readTlsFile(CLIENT_CERT), key: readTlsFile(CLIENT_KEY) } }),
  };
}

function readTlsFile(path: string): Buffer {
  try {
    return readFileSync(path);
  } catch (error) {
    throw new InvalidArgumentError({ argument: 'TEMPORAL__TLS', errorType: errorTypeOf(error) }, { cause: error });
  }
}
