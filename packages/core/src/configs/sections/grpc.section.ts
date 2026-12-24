import { atLeast, defineOptionalNumber } from './section-fields.js';

export type GrpcCompression = '' | 'none' | 'deflate' | 'gzip';

export type GrpcChannelSettings = Record<string, number | string>;

const COMPRESSIONS: readonly string[] = ['', 'none', 'deflate', 'gzip'];
const MEBIBYTE = 1024 * 1024;

const SERVICE_CONFIG = JSON.stringify({
  methodConfig: [
    {
      name: [{}],
      timeout: '10s',
      waitForReady: true,
      retryPolicy: {
        maxAttempts: 5,
        initialBackoff: '0.1s',
        maxBackoff: '1s',
        backoffMultiplier: 2,
        retryableStatusCodes: ['UNAVAILABLE', 'ABORTED', 'RESOURCE_EXHAUSTED'],
      },
    },
  ],
  retryThrottling: { maxTokens: 10, tokenRatio: 0.1 },
});

export class GrpcTlsConfigSection {
  IS_ENABLED = false;
  CERT_FILE = '';
  KEY_FILE = '';
  CA_FILE = '';
  REQUIRE_CLIENT_AUTH = false;

  validate(): string[] {
    const issues: string[] = [];
    if (this.IS_ENABLED && (this.CERT_FILE === '' || this.KEY_FILE === '')) {
      issues.push('GRPC__TLS__CERT_FILE and GRPC__TLS__KEY_FILE are required when GRPC__TLS__IS_ENABLED is true');
    }
    if (this.REQUIRE_CLIENT_AUTH && this.CA_FILE === '') {
      issues.push('GRPC__TLS__CA_FILE is required when GRPC__TLS__REQUIRE_CLIENT_AUTH is true');
    }
    return issues;
  }
}

export class GrpcStubTlsConfigSection {
  IS_ENABLED = false;
  CA_FILE = '';
  CERT_FILE = '';
  KEY_FILE = '';

  validate(): string[] {
    return (this.CERT_FILE === '') === (this.KEY_FILE === '')
      ? []
      : ['GRPC__STUB_TLS__CERT_FILE and GRPC__STUB_TLS__KEY_FILE must be set together'];
  }
}

export class GrpcConfigSection {
  SERVE_PORT = 8100;
  SERVE_HOST = '[::]';
  SERVER_OPTIONS: GrpcChannelSettings = {
    'grpc.max_metadata_size': 16 * 1024,
    'grpc.max_receive_message_length': 128 * MEBIBYTE,
    'grpc.max_send_message_length': 128 * MEBIBYTE,
    'grpc.keepalive_time_ms': 7_200_000,
    'grpc.keepalive_timeout_ms': 20_000,
    'grpc.keepalive_permit_without_calls': 1,
    'grpc.max_connection_idle_ms': 600_000,
    'grpc.max_connection_age_ms': 1_800_000,
    'grpc.max_connection_age_grace_ms': 5_000,
  };
  STUB_OPTIONS: GrpcChannelSettings = {
    'grpc.max_metadata_size': 16 * 1024,
    'grpc.max_receive_message_length': 128 * MEBIBYTE,
    'grpc.max_send_message_length': 128 * MEBIBYTE,
    'grpc.keepalive_time_ms': 300_000,
    'grpc.keepalive_timeout_ms': 20_000,
    'grpc.keepalive_permit_without_calls': 1,
    'grpc.service_config': SERVICE_CONFIG,
  };
  STUB_COMPRESSION: GrpcCompression = '';
  SHUTDOWN_GRACE_SECONDS = 0;
  declare MAX_CONCURRENT_RPCS: number | undefined;
  TLS = new GrpcTlsConfigSection();
  STUB_TLS = new GrpcStubTlsConfigSection();

  constructor() {
    defineOptionalNumber(this, 'MAX_CONCURRENT_RPCS');
  }

  validate(): string[] {
    const issues = atLeast('GRPC', this, { MAX_CONCURRENT_RPCS: 1 });
    if (!Number.isInteger(this.SERVE_PORT) || this.SERVE_PORT < 0 || this.SERVE_PORT > 65535) {
      issues.push('GRPC__SERVE_PORT must be an integer between 0 and 65535');
    }
    if (!COMPRESSIONS.includes(this.STUB_COMPRESSION)) {
      issues.push('GRPC__STUB_COMPRESSION must be one of none, deflate or gzip');
    }
    if (this.SHUTDOWN_GRACE_SECONDS < 0) issues.push('GRPC__SHUTDOWN_GRACE_SECONDS must not be negative');
    return issues;
  }
}

export class GrpcRateLimitConfigSection {
  IS_ENABLED = false;
  KEY_PREFIX = '';
  FAIL_CLOSED = true;
  SKIP_METHODS: string[] = ['/grpc.health.v1.Health/Check', '/grpc.health.v1.Health/Watch'];
  IDENTITY_FROM_ACCESS_TOKEN = true;
}
