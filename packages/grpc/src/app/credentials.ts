import { readFileSync } from 'node:fs';
import { ConfigurationError, resolveConfig } from '@archinest/core';
import type { GrpcStubTlsConfigSection, GrpcTlsConfigSection } from '@archinest/core';
import { credentials, ServerCredentials } from '@grpc/grpc-js';
import type { ChannelCredentials } from '@grpc/grpc-js';

function readPem(path: string): Buffer | null {
  if (path === '') return null;
  try {
    return readFileSync(path);
  } catch (error) {
    throw new ConfigurationError({ operation: 'grpc_tls', reason: 'unreadable_pem_file' }, { cause: error });
  }
}

export function grpcServerCredentials(tls: GrpcTlsConfigSection = resolveConfig().GRPC.TLS): ServerCredentials {
  if (!tls.IS_ENABLED) return ServerCredentials.createInsecure();
  const privateKey = readPem(tls.KEY_FILE);
  const certificate = readPem(tls.CERT_FILE);
  if (privateKey === null || certificate === null) {
    throw new ConfigurationError({ operation: 'grpc_tls', reason: 'missing_server_certificate_or_key' });
  }
  return ServerCredentials.createSsl(
    readPem(tls.CA_FILE),
    [{ private_key: privateKey, cert_chain: certificate }],
    tls.REQUIRE_CLIENT_AUTH,
  );
}

export function grpcChannelCredentials(tls: GrpcStubTlsConfigSection = resolveConfig().GRPC.STUB_TLS): ChannelCredentials {
  if (!tls.IS_ENABLED) return credentials.createInsecure();
  return credentials.createSsl(readPem(tls.CA_FILE), readPem(tls.KEY_FILE), readPem(tls.CERT_FILE));
}
