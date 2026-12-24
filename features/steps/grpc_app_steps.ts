import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError } from '@archinest/core';
import { GrpcRateLimit, GrpcServerInterceptor } from '@archinest/grpc';
import type { GrpcCall } from '@archinest/grpc';
import { Given, Then, When } from '@cucumber/cucumber';
import { status } from '@grpc/grpc-js';
import type { CallHandler } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { freePort } from '../../test-support/free-port.js';
import { captureError } from '../test_helpers.js';
import { GrpcTestConfig, grpcServer, invoke, startGrpcServer } from '../test_grpc.js';
import type { RpcOutcome } from '../test_grpc.js';
import type { ScenarioContext } from '../scenario_context.js';

class OrderRecorder extends GrpcServerInterceptor {
  constructor(
    private readonly name: string,
    private readonly seen: string[],
  ) {
    super();
  }

  protected interceptCall(_call: GrpcCall, next: CallHandler): Observable<unknown> {
    this.seen.push(this.name);
    return next.handle();
  }
}

Given('custom gRPC interceptors {string}', function (this: ScenarioContext, names: string) {
  const seen: string[] = [];
  this.store('grpc.order', seen);
  this.store('grpc.custom', names.split(',').map((name) => new OrderRecorder(name, seen)));
});

When('a gRPC app is created with the custom interceptors', async function (this: ScenarioContext) {
  await startGrpcServer(this, { interceptors: this.require<OrderRecorder[]>('grpc.custom') });
  await invoke(grpcServer(this).url, 'unary_unary');
});

Then('the gRPC app should run the custom interceptors in the order {string}', function (this: ScenarioContext, names: string) {
  assert.deepEqual(this.require<string[]>('grpc.order'), names.split(','));
});

interface Certificates {
  ca: string;
  serverCert: string;
  serverKey: string;
  clientCert: string;
  clientKey: string;
}

function openssl(directory: string, ...parameters: string[]): void {
  execFileSync('openssl', parameters, { cwd: directory, stdio: 'ignore' });
}

function certificates(world: ScenarioContext): Certificates {
  const directory = mkdtempSync(join(tmpdir(), 'grpc-tls-'));
  world.onCleanup(() => rmSync(directory, { recursive: true, force: true }));
  const newKey = ['-newkey', 'rsa:2048', '-nodes'];
  openssl(directory, 'req', '-x509', ...newKey, '-days', '1', '-subj', '/CN=test-ca', '-keyout', 'ca.key', '-out', 'ca.pem');
  writeFileSync(join(directory, 'server.ext'), 'subjectAltName=DNS:localhost,IP:127.0.0.1\n');
  writeFileSync(join(directory, 'client.ext'), 'extendedKeyUsage=clientAuth\n');
  for (const name of ['server', 'client']) {
    openssl(directory, 'req', ...newKey, '-subj', `/CN=${name}`, '-keyout', `${name}.key`, '-out', `${name}.csr`);
    openssl(
      directory,
      'x509',
      '-req',
      ...['-in', `${name}.csr`, '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial'],
      ...['-days', '1', '-extfile', `${name}.ext`, '-out', `${name}.pem`],
    );
  }
  const path = (file: string): string => join(directory, file);
  return {
    ca: path('ca.pem'),
    serverCert: path('server.pem'),
    serverKey: path('server.key'),
    clientCert: path('client.pem'),
    clientKey: path('client.key'),
  };
}

async function callServer(world: ScenarioContext, config: GrpcTestConfig): Promise<void> {
  await startGrpcServer(world, { config });
  world.store('grpc.outcome', await invoke(grpcServer(world).url, 'unary_unary', { config }));
}

When(
  /^a gRPC server with TLS is called by a TLS channel with mutual TLS (required|not required) and a client certificate (presented|not presented)$/,
  async function (this: ScenarioContext, mutual: string, client: string) {
    const files = certificates(this);
    const config = new GrpcTestConfig();
    Object.assign(config.GRPC.TLS, { IS_ENABLED: true, CERT_FILE: files.serverCert, KEY_FILE: files.serverKey });
    if (mutual === 'required') Object.assign(config.GRPC.TLS, { CA_FILE: files.ca, REQUIRE_CLIENT_AUTH: true });
    Object.assign(config.GRPC.STUB_TLS, { IS_ENABLED: true, CA_FILE: files.ca });
    if (client === 'presented') {
      Object.assign(config.GRPC.STUB_TLS, { CERT_FILE: files.clientCert, KEY_FILE: files.clientKey });
    }
    await callServer(this, config);
  },
);

When('a gRPC server without TLS is called by a plaintext channel', async function (this: ScenarioContext) {
  await callServer(this, new GrpcTestConfig());
});

When(
  'a gRPC server with {word} compression and a string option is called by a channel with the same settings',
  async function (this: ScenarioContext, compression: 'none' | 'deflate' | 'gzip') {
    const config = new GrpcTestConfig();
    config.GRPC.STUB_COMPRESSION = compression;
    config.GRPC.SERVER_OPTIONS = { ...config.GRPC.SERVER_OPTIONS, 'grpc.primary_user_agent': 'archinest-test' };
    config.GRPC.STUB_OPTIONS = { ...config.GRPC.STUB_OPTIONS, 'grpc.primary_user_agent': 'archinest-test' };
    await callServer(this, config);
  },
);

Then('the TLS call should be {word}', function (this: ScenarioContext, outcome: string) {
  const { error } = this.require<RpcOutcome>('grpc.outcome');
  assert.equal(error === undefined ? 'served' : 'rejected', outcome, error?.details);
});

Then('a call to the stopped gRPC server should be rejected', async function (this: ScenarioContext) {
  const { app, url, config } = grpcServer(this);
  await app.close();
  const { error } = await invoke(url, 'unary_unary', { config });
  assert.ok(error !== undefined);
});

function configIssues(env: Record<string, string>): Promise<unknown> {
  return captureError(() => GrpcTestConfig.load({ env }));
}

When('the gRPC config field {word} is set to {word}', async function (this: ScenarioContext, field: string, value: string) {
  this.store('error', await configIssues({ [`GRPC__${field}`]: value }));
});

When('a gRPC config is built with {word}', async function (this: ScenarioContext, settings: string) {
  const entries = settings.split(',').map((setting) => {
    const value = setting.endsWith('IS_ENABLED') || setting.endsWith('REQUIRE_CLIENT_AUTH') ? 'true' : '/tmp/file.pem';
    return [`GRPC__${setting.replace('.', '__')}`, value] as const;
  });
  this.store('error', await configIssues(Object.fromEntries(entries)));
});

Then(/^the gRPC (?:field setting|config) should be (accepted|rejected)$/, function (this: ScenarioContext, outcome: string) {
  const error = this.get('error');
  assert.ok(error === undefined || error instanceof ConfigError);
  assert.equal(error === undefined ? 'accepted' : 'rejected', outcome);
});

Given(
  'gRPC rate limiting is enabled with fail closed set to {word} and an unreachable Redis',
  async function (this: ScenarioContext, failClosed: string) {
    this.store(
      'grpc.config',
      GrpcTestConfig.load({
        env: {
          GRPC_RATE_LIMIT__IS_ENABLED: 'true',
          GRPC_RATE_LIMIT__FAIL_CLOSED: failClosed,
          REDIS__MASTER_HOST: '127.0.0.1',
          REDIS__PORT: String(await freePort()),
          REDIS__SOCKET_CONNECT_TIMEOUT: '1',
          REDIS__RETRY__ATTEMPTS: '0',
        },
      }),
    );
  },
);

When('the gRPC app is set up', async function (this: ScenarioContext) {
  const config = this.require<GrpcTestConfig>('grpc.config');
  await startGrpcServer(this, { config, decorators: [GrpcRateLimit({ callsCount: 1, seconds: 60 })] });
});

Then('a rate limited call should be {word}', async function (this: ScenarioContext, outcome: string) {
  const { error } = await invoke(grpcServer(this).url, 'unary_unary');
  assert.equal(error === undefined ? 'served' : status[error.code].toLowerCase(), outcome, error?.details);
});
