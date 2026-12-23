import { describe, expect, it } from 'vitest';
import { GrpcConfigSection, GrpcStubTlsConfigSection, GrpcTlsConfigSection } from './grpc.section.js';

describe('gRPC config sections', () => {
  it('accepts the defaults', () => {
    expect(new GrpcConfigSection().validate()).toEqual([]);
    expect(new GrpcTlsConfigSection().validate()).toEqual([]);
    expect(new GrpcStubTlsConfigSection().validate()).toEqual([]);
  });

  it('reports a bad port, compression and grace period', () => {
    const section = Object.assign(new GrpcConfigSection(), {
      SERVE_PORT: 70_000,
      STUB_COMPRESSION: 'brotli',
      SHUTDOWN_GRACE_SECONDS: -1,
    });

    expect(section.validate()).toHaveLength(3);
  });

  it('requires a certificate, key and client CA for server TLS', () => {
    const tls = Object.assign(new GrpcTlsConfigSection(), { IS_ENABLED: true, REQUIRE_CLIENT_AUTH: true });

    expect(tls.validate()).toHaveLength(2);
  });

  it('wants the client certificate and key together', () => {
    const tls = Object.assign(new GrpcStubTlsConfigSection(), { CERT_FILE: 'client.pem' });

    expect(tls.validate()).toHaveLength(1);
  });
});
