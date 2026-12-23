import assert from 'node:assert/strict';
import {
  BaseConfig,
  buildConfig,
  InvalidArgumentError,
  SamanPaymentRequestDto,
  SamanReverseRequestDto,
  SamanShaparakConfigSection,
  SamanVerifyRequestDto,
} from '@archinest/core';
import type { BaseError } from '@archinest/core';
import { SamanIpgModule, SamanNeoPgShaparakPaymentAdapter, SamanShaparakPaymentAdapter } from '@archinest/saman-ipg';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { ScenarioContext } from '../scenario_context.js';
import { fakeGateway } from '../test_payment_gateway.js';
import type { FakeGateway, GatewayAnswer } from '../test_payment_gateway.js';
import { captureError, errorName } from '../test_helpers.js';

interface SamanGateway {
  server: FakeGateway;
  script: Map<string, GatewayAnswer>;
  headers: Map<string, Record<string, string>>;
}

class SamanTestConfig extends BaseConfig {}

const DEFAULT_IPG_URL = 'https://pay.shaparak.ir/default';

async function gatewayOf(world: ScenarioContext): Promise<SamanGateway> {
  const existing = world.get<SamanGateway>('saman-gateway');
  if (existing !== undefined) return existing;
  const script: SamanGateway['script'] = new Map();
  const headers: SamanGateway['headers'] = new Map([['token', { 'X-IPG-Url': DEFAULT_IPG_URL }]]);
  const server = await fakeGateway(world, (request) => {
    const endpoint = request.path.slice(1);
    const answer = script.get(endpoint) ?? { status: 599, body: 'unscripted' };
    return typeof answer === 'string' ? answer : { ...answer, headers: headers.get(endpoint) };
  });
  const gateway = { server, script, headers };
  world.store('saman-gateway', gateway);
  return gateway;
}

function gatewayConfig(base: string, terminal: string): SamanShaparakConfigSection {
  const config = new SamanShaparakConfigSection();
  config.TERMINAL_ID = terminal;
  config.PAYMENT_URL = `${base}/token`;
  config.VERIFY_URL = `${base}/verify`;
  config.REVERSE_URL = `${base}/reverse`;
  return config;
}

async function create(world: ScenarioContext, kind: string, config: SamanShaparakConfigSection): Promise<void> {
  world.store('saman-kind', kind);
  world.store(
    'saman-error',
    await captureError(() => {
      const adapter = kind === 'Neo-PG' ? new SamanNeoPgShaparakPaymentAdapter(config) : new SamanShaparakPaymentAdapter(config);
      world.onCleanup(() => adapter.close());
      world.store('saman-adapter', adapter);
    }),
  );
}

async function createFor(
  world: ScenarioContext,
  kind: string,
  change: (config: SamanShaparakConfigSection) => void = () => undefined,
  terminal = '13579',
): Promise<void> {
  const config = gatewayConfig((await gatewayOf(world)).server.url, terminal);
  change(config);
  await create(world, kind, config);
  assert.equal(world.get('saman-error'), undefined);
}

const adapterOf = (world: ScenarioContext): SamanShaparakPaymentAdapter =>
  world.require<SamanShaparakPaymentAdapter>('saman-adapter');

async function call(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  world.store('saman-result', undefined);
  world.store(
    'saman-error',
    await captureError(async () => {
      world.store('saman-result', await action());
    }),
  );
}

function resultOf(world: ScenarioContext): Record<string, unknown> {
  assert.equal(world.get('saman-error'), undefined);
  return world.require<Record<string, unknown>>('saman-result');
}

Given('Saman debug logging is captured', function (this: ScenarioContext) {
  const lines: string[] = [];
  const prototype = Logger.prototype as unknown as Record<string, unknown>;
  const original = prototype['debug'];
  prototype['debug'] = (message: unknown) => {
    lines.push(String(message));
  };
  this.onCleanup(() => {
    prototype['debug'] = original;
  });
  this.store('saman-logs', lines);
});

Given(
  /^a (classic|Neo-PG) Saman adapter with terminal "([^"]*)"$/,
  async function (this: ScenarioContext, kind: string, terminal: string) {
    await createFor(this, kind, undefined, terminal);
  },
);

Given(
  /^a (classic|Neo-PG) Saman adapter allowing IPG hosts "([^"]*)"$/,
  async function (this: ScenarioContext, kind: string, hosts: string) {
    await createFor(this, kind, (config) => {
      config.ALLOWED_IPG_HOSTS = hosts.split(',');
    });
  },
);

Given(
  /^a (classic|Neo-PG) Saman adapter with a (\d+) second timeout$/,
  async function (this: ScenarioContext, kind: string, seconds: string) {
    await createFor(this, kind, (config) => {
      config.TIMEOUT = Number(seconds);
    });
  },
);

Given(
  /^a (classic|Neo-PG) Saman adapter using proxies "([^"]*)"$/,
  async function (this: ScenarioContext, kind: string, proxies: string) {
    const { server } = await gatewayOf(this);
    const named = new Map([
      ['first', await fakeGateway(this, () => ({ status: 200, body: '{}' }))],
      ['second', await fakeGateway(this, () => ({ status: 200, body: '{}' }))],
    ]);
    this.store('saman-proxies', named);
    await createFor(this, kind, (config) => {
      if (proxies === 'none') return;
      config.PAYMENT_URL = `${server.url}/token`;
      config.REVERSE_URL = 'http://sep.invalid/reverse';
      for (const pair of proxies.split(',')) {
        const [scheme, name] = pair.split('=') as ['http' | 'https', string];
        config.PROXIES[scheme] = named.get(name)?.url ?? '';
      }
    });
  },
);

Given('the global Saman terminal id is {string}', function (this: ScenarioContext, terminal: string) {
  this.store('saman-terminal', terminal);
});

Given(
  'the Saman {string} endpoint answers {int} with JSON:',
  async function (this: ScenarioContext, endpoint: string, status: number, body: string) {
    (await gatewayOf(this)).script.set(endpoint, { status, body });
  },
);

Given(
  'the Saman {string} endpoint answers {int} with raw body {string}',
  async function (this: ScenarioContext, endpoint: string, status: number, body: string) {
    (await gatewayOf(this)).script.set(endpoint, { status, body });
  },
);

Given(
  'the Saman {string} endpoint sends header {string} with value {string}',
  async function (this: ScenarioContext, endpoint: string, name: string, value: string) {
    (await gatewayOf(this)).headers.set(endpoint, { [name]: value });
  },
);

Given('the Saman {string} endpoint sends no header {string}', async function (this: ScenarioContext, endpoint: string, name: string) {
  const headers = (await gatewayOf(this)).headers.get(endpoint);
  delete headers?.[name];
});

Given(
  /^the Saman "(\w+)" endpoint fails with a (connection error|timeout)$/,
  async function (this: ScenarioContext, endpoint: string, failure: string) {
    (await gatewayOf(this)).script.set(endpoint, failure === 'timeout' ? 'hang' : 'drop');
    if (failure === 'timeout') {
      await createFor(this, this.require<string>('saman-kind'), (config) => {
        config.TIMEOUT = 0.3;
      });
    }
  },
);

When('I close the Saman adapter', function (this: ScenarioContext) {
  adapterOf(this).close();
});

When('I use the Saman adapter as a context manager', async function (this: ScenarioContext) {
  const { server } = await gatewayOf(this);
  const neoPg = this.require<string>('saman-kind') === 'Neo-PG';
  const app = await NestFactory.createApplicationContext(
    SamanIpgModule.forRoot({ config: gatewayConfig(server.url, '13579'), neoPg }),
    { logger: false },
  );
  this.store('saman-adapter', app.get(SamanShaparakPaymentAdapter));
  await app.close();
});

When(/^I create a (classic|Neo-PG) Saman adapter with no terminal$/, async function (this: ScenarioContext, kind: string) {
  await create(this, kind, gatewayConfig((await gatewayOf(this)).server.url, ''));
});

When(/^I create a (classic|Neo-PG) Saman adapter from global config$/, async function (this: ScenarioContext, kind: string) {
  const { url } = (await gatewayOf(this)).server;
  const config = buildConfig(SamanTestConfig, {
    SAMAN_SHAPARAK__TERMINAL_ID: this.require<string>('saman-terminal'),
    SAMAN_SHAPARAK__PAYMENT_URL: `${url}/token`,
    SAMAN_SHAPARAK__VERIFY_URL: `${url}/verify`,
    SAMAN_SHAPARAK__REVERSE_URL: `${url}/reverse`,
  });
  await create(this, kind, config.SAMAN_SHAPARAK);
  assert.equal(this.get('saman-error'), undefined);
});

async function initiate(world: ScenarioContext, plain: object): Promise<void> {
  await call(world, () => adapterOf(world).initiatePayment(SamanPaymentRequestDto.validate(plain)));
}

When(
  'I initiate a Saman payment of {int} for reservation {string} redirecting to {string}',
  async function (this: ScenarioContext, amount: number, resNum: string, redirectUrl: string) {
    await initiate(this, { amount, resNum, redirectUrl });
  },
);

When(
  'I initiate a Saman payment of {int} redirecting to {string} with options:',
  async function (this: ScenarioContext, amount: number, redirectUrl: string, table: DataTable) {
    const row = table.hashes()[0] as Record<string, string>;
    await initiate(this, {
      amount,
      redirectUrl,
      resNum: row['ResNum'],
      cellNumber: row['CellNumber'],
      wage: Number(row['Wage']),
      tokenExpiryInMin: Number(row['TokenExpiryInMin']),
      hashedCardNumber: row['HashedCardNumber'],
    });
  },
);

When('I verify Saman reference {string}', async function (this: ScenarioContext, referenceNumber: string) {
  await call(this, () => adapterOf(this).verifyPayment(SamanVerifyRequestDto.validate({ referenceNumber })));
});

When('I reverse Saman reference {string}', async function (this: ScenarioContext, referenceNumber: string) {
  await call(this, () => adapterOf(this).reversePayment(SamanReverseRequestDto.validate({ referenceNumber })));
});

When(/^I build a Saman payment request with (\w+) (\S+)$/, async function (this: ScenarioContext, field: string, value: string) {
  const changes: Record<string, object> = {
    amount: { amount: Number(value) },
    token_expiry: { tokenExpiryInMin: Number(value) },
    redirect_url: { redirectUrl: value },
    res_num: { resNum: undefined },
  };
  const plain = { amount: 100, resNum: 'R1', redirectUrl: 'https://a.example/r', ...changes[field] };
  this.store('saman-error', await captureError(() => SamanPaymentRequestDto.validate(plain)));
});

Then(
  'the Saman initiation response has status {int} and token {string}',
  function (this: ScenarioContext, status: number, token: string) {
    assert.equal(resultOf(this)['status'], status);
    assert.equal(resultOf(this)['token'], token);
  },
);

Then('the Saman initiation response has status {int} and no token', function (this: ScenarioContext, status: number) {
  assert.equal(resultOf(this)['status'], status);
  assert.equal(resultOf(this)['token'], undefined);
});

Then('the Saman initiation response has no error', function (this: ScenarioContext) {
  assert.equal(resultOf(this)['errorCode'], undefined);
  assert.equal(resultOf(this)['errorDesc'], undefined);
});

Then(
  'the Saman initiation response has error code {string} and description {string}',
  function (this: ScenarioContext, code: string, description: string) {
    assert.equal(resultOf(this)['errorCode'], code);
    assert.equal(resultOf(this)['errorDesc'], description);
  },
);

Then('the Saman initiation response has IPG URL {string}', function (this: ScenarioContext, url: string) {
  assert.equal(resultOf(this)['ipgUrl'], url);
});

Then('the Saman initiation response has no IPG URL', function (this: ScenarioContext) {
  assert.equal(resultOf(this)['ipgUrl'], undefined);
});

async function receivedBy(world: ScenarioContext, endpoint: string): Promise<Record<string, unknown>> {
  const { server } = await gatewayOf(world);
  const calls = server.requests.filter((request) => request.path === `/${endpoint}`);
  assert.equal(calls.length, 1);
  return JSON.parse((calls[0] as { body: string }).body) as Record<string, unknown>;
}

Then('the Saman {string} endpoint received JSON with:', async function (this: ScenarioContext, endpoint: string, table: DataTable) {
  const received = await receivedBy(this, endpoint);
  for (const [name, value] of Object.entries(table.hashes()[0] as Record<string, string>)) {
    assert.equal(String(received[name]), value, name);
  }
});

Then('the Saman {string} endpoint received no field {string}', async function (this: ScenarioContext, endpoint: string, field: string) {
  assert.ok(!(field in (await receivedBy(this, endpoint))));
});

Then(
  /^the Saman (?:verification|reversal) (succeeded|failed) with result code (-?\d+) and description "([^"]*)"$/,
  function (this: ScenarioContext, outcome: string, code: string, description: string) {
    assert.equal(resultOf(this)['success'], outcome === 'succeeded');
    assert.equal(resultOf(this)['resultCode'], Number(code));
    assert.equal(resultOf(this)['resultDescription'], description);
  },
);

Then('the Saman verification detail has rrn {string} and reference {string}', function (this: ScenarioContext, rrn: string, ref: string) {
  assert.equal(resultOf(this)['rrn'], rrn);
  assert.equal(resultOf(this)['referenceNumber'], ref);
});

Then(
  'the Saman verification detail has masked pan {string} and hashed pan {string}',
  function (this: ScenarioContext, masked: string, hashed: string) {
    assert.equal(resultOf(this)['maskedPan'], masked);
    assert.equal(resultOf(this)['hashedPan'], hashed);
  },
);

Then(
  'the Saman verification detail has original amount {int}, affective amount {int} and trace {string}',
  function (this: ScenarioContext, original: number, affective: number, trace: string) {
    assert.equal(resultOf(this)['originalAmount'], original);
    assert.equal(resultOf(this)['affectiveAmount'], affective);
    assert.equal(resultOf(this)['traceNo'], trace);
  },
);

Then('the Saman verification detail is empty', function (this: ScenarioContext) {
  const names = ['rrn', 'referenceNumber', 'maskedPan', 'hashedPan', 'originalAmount', 'affectiveAmount', 'traceNo'];
  for (const name of names) assert.equal(resultOf(this)[name], undefined, name);
});

Then('the Saman call fails with {string}', function (this: ScenarioContext, name: string) {
  assert.equal(errorName(this.require<unknown>('saman-error')), name);
});

Then('the Saman failure carries resource type {string}', function (this: ScenarioContext, resourceType: string) {
  assert.equal(this.require<BaseError>('saman-error').details?.['resourceType'], resourceType);
});

Then('the Saman failure carries HTTP status {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.require<BaseError>('saman-error').details?.['statusCode'], status);
});

Then('the Saman HTTP client uses proxy {string}', async function (this: ScenarioContext, expected: string) {
  const { server, script } = await gatewayOf(this);
  script.set('token', { status: 200, body: '{"status":-1,"errorCode":"1"}' });
  script.set('reverse', { status: 200, body: '{}' });
  if (expected === 'none') {
    await adapterOf(this).initiatePayment(
      SamanPaymentRequestDto.validate({ amount: 1, resNum: 'R', redirectUrl: 'https://a.example/r' }),
    );
    assert.equal(server.requests.length, 1);
  } else {
    await adapterOf(this).reversePayment(SamanReverseRequestDto.validate({ referenceNumber: 'R' }));
  }
  for (const [name, proxy] of this.require<Map<string, FakeGateway>>('saman-proxies')) {
    assert.equal(proxy.requests.length, name === expected ? 1 : 0, name);
  }
});

Then('the Saman request is rejected as invalid', function (this: ScenarioContext) {
  assert.ok(this.require<unknown>('saman-error') instanceof InvalidArgumentError);
});

Then(
  'the Saman debug logs name reservation {string} but not {string}, {string} or the redirect URL',
  function (this: ScenarioContext, resNum: string, cell: string, cardHash: string) {
    const logs = this.require<string[]>('saman-logs').join('\n');
    assert.ok(logs.includes(resNum), logs);
    for (const secret of [cell, cardHash, 'shop.example.com']) assert.ok(!logs.includes(secret), secret);
  },
);

Then('the Saman HTTP client is closed', function (this: ScenarioContext) {
  assert.ok(adapterOf(this).closed);
});

Then('the Saman HTTP client times out after {int} seconds', function (this: ScenarioContext, seconds: number) {
  assert.equal(adapterOf(this).timeoutSeconds, seconds);
});
