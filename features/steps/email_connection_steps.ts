import assert from 'node:assert/strict';
import { createServer } from 'node:tls';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { ConfigurationError, EmailConfigSection, InvalidArgumentError, UnavailableError } from '@archinest/core';
import type { EmailAdapter, EmailConnectionManager, EmailConnectionPool } from '@archinest/email';
import type { InMemoryTelemetry } from '@archinest/observability/testing';
import { Given, Then, When } from '@cucumber/cucumber';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import { generateServerCertificate } from '../../test-support/certificates.js';
import type { ScenarioContext } from '../scenario_context.js';
import { ContainerManager } from '../test_containers.js';
import { captureError, eventually, sleep } from '../test_helpers.js';
import { configureMailpit, createAdapter, createPool, emailConfig, mailpitApi } from './email_support.js';
import { closedPort } from './kafka_support.js';

type Session = NonNullable<EmailConnectionManager['session']>;

interface Faults {
  failed: SMTPConnection[];
  used: SMTPConnection[];
  attempts: number;
}

Given('an empty Mailpit mailbox', async function () {
  for (const name of ['mailpit', 'mailpit-plain'] as const) await mailpitApi('/api/v1/messages', 'DELETE', name);
});

Given('the Mailpit SMTP server is configured', function (this: ScenarioContext) {
  configureMailpit(this, 'mailpit');
});

Given('the plain Mailpit SMTP server is configured', function (this: ScenarioContext) {
  configureMailpit(this, 'mailpit-plain');
});

Given('no SMTP server is configured', function (this: ScenarioContext) {
  emailConfig(this);
});

Given('an SMTP endpoint on a closed port', async function (this: ScenarioContext) {
  Object.assign(emailConfig(this), { SMTP_SERVER: '127.0.0.1', SMTP_PORT: await closedPort() });
});

Given('SMTP credentials {string} and {string}', function (this: ScenarioContext, username: string, password: string) {
  Object.assign(emailConfig(this), { USERNAME: username, PASSWORD: password });
});

Given('only the SMTP {word} is set', function (this: ScenarioContext, field: string) {
  const config = emailConfig(this);
  if (field === 'username') config.PASSWORD = '';
  else config.USERNAME = '';
});

Given('the SMTP transport security is {string}', function (this: ScenarioContext, mode: string) {
  Object.assign(emailConfig(this).TLS, { MODE: mode, CA_FILE: '' });
});

Given('the SMTP transport security is {string} verified with the Mailpit CA', function (this: ScenarioContext, mode: string) {
  Object.assign(emailConfig(this).TLS, { MODE: mode, CA_FILE: ContainerManager.get('mailpit').caFile });
});

Given('the SMTP transport security is {string} without credentials', function (this: ScenarioContext, mode: string) {
  Object.assign(emailConfig(this).TLS, { MODE: mode });
  Object.assign(emailConfig(this), { USERNAME: '', PASSWORD: '' });
});

Given('the SMTP transport security is {string} verified with the local SMTPS CA', function (this: ScenarioContext, mode: string) {
  Object.assign(emailConfig(this).TLS, { MODE: mode, CA_FILE: this.require<string>('smtps_ca') });
});

Given('a local SMTPS server', async function (this: ScenarioContext) {
  const certificates = generateServerCertificate();
  this.onCleanup(() => certificates.remove());
  const server = createServer(
    {
      cert: await readFile(join(certificates.directory, 'cert.pem')),
      key: await readFile(join(certificates.directory, 'key.pem')),
    },
    (socket) => {
      socket.on('error', () => socket.destroy());
      socket.write('220 localhost ESMTP\r\n');
      socket.on('data', (data: Buffer) => {
        const command = data.toString().trim().toUpperCase();
        if (command.startsWith('QUIT')) socket.end('221 bye\r\n');
        else socket.write('250 localhost\r\n');
      });
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  this.onCleanup(async () => {
    await new Promise((resolve) => server.close(resolve));
  });
  this.store('smtps_ca', join(certificates.directory, 'cert.pem'));
  Object.assign(emailConfig(this), { SMTP_SERVER: 'localhost', SMTP_PORT: (server.address() as AddressInfo).port });
});

Given('the SMTP sender address {string}', function (this: ScenarioContext, address: string) {
  emailConfig(this).FROM_ADDRESS = address;
});

Given('the SMTP local host name {string} and source address {string}', function (this: ScenarioContext, host: string, address: string) {
  Object.assign(emailConfig(this), { LOCAL_HOSTNAME: host, SOURCE_ADDRESS: address });
});

Given('the configured attachment maximum size is {int} bytes', function (this: ScenarioContext, size: number) {
  emailConfig(this).ATTACHMENTS.MAX_SIZE = size;
});

Given('the connection timeout is {int} seconds', function (this: ScenarioContext, seconds: number) {
  emailConfig(this).POOL.CONNECTION_TIMEOUT = seconds;
});

Given('the connection refresh interval is {int} seconds', function (this: ScenarioContext, seconds: number) {
  emailConfig(this).POOL.CONNECTION_REFRESH_SECONDS = seconds;
});

function replaceSend(
  world: ScenarioContext,
  fault: (connection: SMTPConnection, faults: Faults) => Error | undefined,
): void {
  const original = Object.getOwnPropertyDescriptor(SMTPConnection.prototype, 'send');
  const faults: Faults = { failed: [], used: [], attempts: 0 };
  Object.defineProperty(SMTPConnection.prototype, 'send', {
    configurable: true,
    writable: true,
    value: function (this: SMTPConnection, envelope: unknown, message: unknown, done: (error: Error | null) => void): void {
      faults.attempts += 1;
      const error = fault(this, faults);
      if (error === undefined) {
        faults.used.push(this);
        Reflect.apply(original?.value as (...args: unknown[]) => void, this, [envelope, message, done]);
      } else {
        faults.failed.push(this);
        done(error);
      }
    },
  });
  world.onCleanup(() => {
    if (original !== undefined) Object.defineProperty(SMTPConnection.prototype, 'send', original);
  });
  world.store('email_faults', faults);
}

Given('the next {int} SMTP sends fail', function (this: ScenarioContext, count: number) {
  replaceSend(this, (_connection, faults) =>
    faults.failed.length < count ? Object.assign(new Error('server went away'), { code: 'ECONNECTION' }) : undefined,
  );
});

Given('every SMTP send is rejected with code {int}', function (this: ScenarioContext, code: number) {
  replaceSend(this, () => Object.assign(new Error('rejected'), { code: 'EMESSAGE', responseCode: code }));
});

Given('an email adapter', function (this: ScenarioContext) {
  createAdapter(this);
});

Given('an email connection pool of size {int}', function (this: ScenarioContext, size: number) {
  emailConfig(this).POOL.SIZE = size;
  createPool(this);
});

When('I create an email adapter', async function (this: ScenarioContext) {
  this.store('email_error', await captureError(() => createAdapter(this)));
});

function setField(config: EmailConfigSection, path: string, value: unknown): void {
  const [group, field] = path.includes('.') ? path.split('.') : [undefined, path];
  const target = group === undefined ? config : (Reflect.get(config, group) as object);
  Reflect.set(target, field ?? path, value);
}

function buildConfig(world: ScenarioContext, path: string, value: unknown): void {
  const config = new EmailConfigSection();
  setField(config, path, value);
  world.store('email_issues', config.validate());
}

When('I build an email config with {word} set to {int}', function (this: ScenarioContext, field: string, value: number) {
  buildConfig(this, field, value);
});

When(/^I build an email config with TLS setting (\w+) set to (.+)$/, function (this: ScenarioContext, field: string, value: string) {
  buildConfig(this, `TLS.${field}`, JSON.parse(value));
});

Then('the email config is rejected for {word}', function (this: ScenarioContext, field: string) {
  const issues = this.require<string[]>('email_issues');
  const suffix = field.replaceAll('.', '__');
  assert.ok(issues.some((issue) => issue.split(' ')[0]?.endsWith(suffix)), issues.join('\n'));
});

function record(world: ScenarioContext, connection: EmailConnectionManager): void {
  const connections = world.get<EmailConnectionManager[]>('email_connections') ?? [];
  const sessions = world.get<(Session | undefined)[]>('email_sessions') ?? [];
  world.store('email_connections', [...connections, connection]);
  world.store('email_sessions', [...sessions, connection.session]);
}

const pool = (world: ScenarioContext): EmailConnectionPool => world.require<EmailConnectionPool>('email_pool');
const connections = (world: ScenarioContext): EmailConnectionManager[] => world.require<EmailConnectionManager[]>('email_connections');
const sessions = (world: ScenarioContext): Session[] => world.require<Session[]>('email_sessions');

When('I take a connection from the pool', async function (this: ScenarioContext) {
  record(this, await pool(this).getConnection());
});

When('I try to take a connection from the pool {int} times', async function (this: ScenarioContext, count: number) {
  const errors: unknown[] = [];
  for (let attempt = 0; attempt < count; attempt += 1) errors.push(await captureError(() => pool(this).getConnection()));
  this.store('email_attempts', errors);
});

When('I return the connection to the pool', function (this: ScenarioContext) {
  const last = connections(this).at(-1);
  assert.ok(last);
  pool(this).returnConnection(last);
});

When('I wait {float} seconds', async function (seconds: number) {
  await sleep(seconds * 1000);
});

Then('each attempt raised an invalid argument error for {string}', function (this: ScenarioContext, argument: string) {
  const errors = this.require<unknown[]>('email_attempts');
  assert.ok(errors.length > 0);
  for (const error of errors) {
    assert.ok(error instanceof InvalidArgumentError, String(error));
    assert.equal(error.details?.['argumentName'], argument);
  }
});

Then('each attempt raised an unavailable error for {string}', function (this: ScenarioContext, resource: string) {
  const errors = this.require<unknown[]>('email_attempts');
  assert.ok(errors.length > 0);
  for (const error of errors) {
    assert.ok(error instanceof UnavailableError, String(error));
    assert.equal(error.details?.['resourceType'], resource);
  }
});

Then('an unavailable error is raised for {string}', function (this: ScenarioContext, resource: string) {
  const error = this.get('email_error');
  assert.ok(error instanceof UnavailableError, String(error));
  assert.equal(error.details?.['resourceType'], resource);
});

Then('a configuration error is raised for {string}', function (this: ScenarioContext, operation: string) {
  const error = this.get('email_error');
  assert.ok(error instanceof ConfigurationError, String(error));
  assert.equal(error.details?.['operation'], operation);
});

Then('an invalid argument error is raised for {string}', function (this: ScenarioContext, argument: string) {
  const error = this.get('email_error');
  assert.ok(error instanceof InvalidArgumentError, String(error));
  assert.equal(error.details?.['argumentName'], argument);
});

function cause(world: ScenarioContext): Error & { code?: string } {
  const error = world.get('email_error');
  assert.ok(error instanceof Error && error.cause instanceof Error, String(error));
  return error.cause;
}

Then('the unavailable error was caused by a connection error', function (this: ScenarioContext) {
  assert.match(cause(this).message, /ECONNREFUSED/);
});

Then('the unavailable error was caused by a dropped SMTP session', function (this: ScenarioContext) {
  assert.equal(cause(this).code, 'ECONNECTION');
});

Then('the unavailable error was caused by an authentication failure', function (this: ScenarioContext) {
  assert.equal(cause(this).code, 'EAUTH');
});

Then('the unavailable error was caused by a certificate verification failure', function (this: ScenarioContext) {
  assert.match(cause(this).message, /certificate/i);
});

Then('the unavailable error was caused by a missing STARTTLS offer', function (this: ScenarioContext) {
  assert.equal(cause(this).code, 'ETLS');
});

function idleSession(world: ScenarioContext): Session {
  const [connection] = world.require<EmailAdapter>('email_adapter').connectionPool.idleConnections;
  assert.ok(connection?.session, 'the adapter holds no SMTP session');
  return connection.session;
}

Then('the adapter session is encrypted with TLS', function (this: ScenarioContext) {
  assert.equal(idleSession(this).encrypted, true);
});

Then('the adapter session is not encrypted with TLS', function (this: ScenarioContext) {
  assert.equal(idleSession(this).encrypted, false);
});

Then('the pooled session is encrypted with TLS', function (this: ScenarioContext) {
  assert.equal(sessions(this).at(-1)?.encrypted, true);
});

Then(
  'the adapter session says EHLO as {string} from source address {string}',
  function (this: ScenarioContext, host: string, address: string) {
    const connection = Reflect.get(idleSession(this), 'connection') as object;
    assert.equal(Reflect.get(connection, 'name'), host);
    assert.equal((Reflect.get(connection, '_socket') as { localAddress?: string }).localAddress, address);
  },
);

Then('every failed SMTP session was closed', function (this: ScenarioContext) {
  const { failed } = this.require<Faults>('email_faults');
  assert.ok(failed.length > 0);
  assert.ok(failed.every((connection) => Reflect.get(connection, '_closing') === true));
});

Then('the delivered email was sent over a new SMTP session', function (this: ScenarioContext) {
  const { failed, used } = this.require<Faults>('email_faults');
  assert.equal(used.length, 1);
  assert.notEqual(used[0], failed[0]);
});

Then('the SMTP server was tried {int} time', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<Faults>('email_faults').attempts, count);
});

Then('the adapter holds no open SMTP session', function (this: ScenarioContext) {
  const { idleConnections } = this.require<EmailAdapter>('email_adapter').connectionPool;
  assert.ok(idleConnections.every((connection) => connection.session === undefined));
});

Then('the connection is established', function (this: ScenarioContext) {
  assert.ok(connections(this).at(-1)?.session);
});

Then('the same connection is handed out', function (this: ScenarioContext) {
  assert.equal(connections(this)[0], connections(this).at(-1));
});

Then('the same SMTP session was kept', function (this: ScenarioContext) {
  assert.equal(sessions(this)[0], sessions(this).at(-1));
  assert.equal(sessions(this)[0]?.closed, false);
});

Then(/^the SMTP session was replaced (yes|no)$/, function (this: ScenarioContext, replaced: string) {
  assert.equal(sessions(this)[0] !== sessions(this).at(-1), replaced === 'yes');
});

Then('the first SMTP session was closed', function (this: ScenarioContext) {
  assert.notEqual(sessions(this)[0], sessions(this).at(-1));
  assert.equal(sessions(this)[0]?.closed, true);
  assert.equal(sessions(this).at(-1)?.closed, false);
});

Then('the {string} span points at the active Mailpit SMTP server', async function (this: ScenarioContext, name: string) {
  const mailpit = ContainerManager.get('mailpit');
  const span = await eventually(
    () => this.require<InMemoryTelemetry>('adapter_telemetry').spans.findLast((finished) => finished.name === name),
    { description: `a "${name}" span` },
  );
  assert.equal(span.attributes['server.address'], mailpit.host);
  assert.equal(span.attributes['server.port'], mailpit.smtpPort);
});
