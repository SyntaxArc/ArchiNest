import assert from 'node:assert/strict';
import {
  BaseConfig,
  InternalError,
  InvalidArgumentError,
  ParsianConfirmRequestDto,
  ParsianConfirmWithAmountRequestDto,
  ParsianPaymentRequestDto,
  ParsianReverseRequestDto,
  ParsianShaparakConfigSection,
  UnavailableError,
} from '@archinest/core';
import type { BaseError } from '@archinest/core';
import { ParsianIpgModule, ParsianShaparakPaymentAdapter } from '@archinest/parsian-ipg';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Given, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';
import { fakeGateway } from '../test_payment_gateway.js';
import type { FakeGateway, GatewayAnswer, GatewayRequest } from '../test_payment_gateway.js';
import { captureError, errorName } from '../test_helpers.js';

type Script = Map<string, GatewayAnswer>;

interface ParsianGateway {
  server: FakeGateway;
  script: Script;
  wsdlHangs: boolean;
  publishedPath?: string;
}

class ParsianTestConfig extends BaseConfig {}

const SERVICES: Record<string, string> = {
  SalePaymentRequest: 'sale',
  ConfirmPayment: 'confirm',
  ConfirmPaymentWithAmount: 'confirm',
  ReversalRequest: 'reversal',
};

const namespaceOf = (service: string): string => `https://gateway.test/parsian/${service}`;

function wsdl(service: string, address?: string): string {
  const operations = Object.entries(SERVICES)
    .filter(([, owner]) => owner === service)
    .map(
      ([name]) =>
        `<wsdl:operation name="${name}"><soap:operation soapAction="${namespaceOf(service)}/${name}" style="document"/></wsdl:operation>`,
    )
    .join('');
  const published =
    address === undefined ? '' : `<wsdl:service name="s"><wsdl:port name="p"><soap:address location="${address}"/></wsdl:port></wsdl:service>`;
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" ' +
    `targetNamespace="${namespaceOf(service)}"><wsdl:binding name="b" type="t">${operations}</wsdl:binding>${published}</wsdl:definitions>`
  );
}

const soapReply = (body: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${body}</soap:Body></soap:Envelope>`;

const operationOf = (request: GatewayRequest): string => /<soap:Body><(\w+) /.exec(request.body)?.[1] ?? '';

async function gatewayOf(world: ScenarioContext): Promise<ParsianGateway> {
  const existing = world.get<ParsianGateway>('parsian-gateway');
  if (existing !== undefined) return existing;
  const script: Script = new Map();
  const state = { script, wsdlHangs: false } as ParsianGateway;
  state.server = await fakeGateway(world, (request) => {
    if (request.method === 'GET') {
      const service = request.path.split('/').at(-1) as string;
      const address = state.publishedPath === undefined ? undefined : `${state.server.url}/${state.publishedPath}/${service}`;
      return state.wsdlHangs ? 'hang' : { status: 200, body: wsdl(service, address) };
    }
    return script.get(operationOf(request)) ?? { status: 404, body: '' };
  });
  world.store('parsian-gateway', state);
  return state;
}

function gatewayConfig(base: string, account: string): ParsianShaparakConfigSection {
  const config = new ParsianShaparakConfigSection();
  config.LOGIN_ACCOUNT = account;
  config.PAYMENT_WSDL_URL = `${base}/sale?wsdl`;
  config.CONFIRM_WSDL_URL = `${base}/confirm?wsdl`;
  config.REVERSAL_WSDL_URL = `${base}/reversal?wsdl`;
  return config;
}

async function create(world: ScenarioContext, config: ParsianShaparakConfigSection): Promise<void> {
  const error = await captureError(async () => {
    const adapter = new ParsianShaparakPaymentAdapter(config);
    world.onCleanup(() => adapter.close());
    await adapter.connect();
    world.store('parsian-adapter', adapter);
  });
  world.store('parsian-error', error);
}

const adapterOf = (world: ScenarioContext): ParsianShaparakPaymentAdapter =>
  world.require<ParsianShaparakPaymentAdapter>('parsian-adapter');

async function call(world: ScenarioContext, action: () => Promise<unknown>): Promise<void> {
  world.store('parsian-result', undefined);
  world.store(
    'parsian-error',
    await captureError(async () => {
      world.store('parsian-result', await action());
    }),
  );
}

function resultOf(world: ScenarioContext): Record<string, unknown> {
  assert.equal(world.get('parsian-error'), undefined);
  return world.require<Record<string, unknown>>('parsian-result');
}

Given('the Parsian WSDL names the service path {string}', async function (this: ScenarioContext, path: string) {
  (await gatewayOf(this)).publishedPath = path;
});

Then('the Parsian gateway received {string} at the path {string}', async function (this: ScenarioContext, operation: string, path: string) {
  const { server } = await gatewayOf(this);
  const request = server.requests.find((item) => item.method === 'POST' && operationOf(item) === operation);
  assert.equal(request?.path, path);
});

Given('a Parsian adapter with login account {string}', async function (this: ScenarioContext, account: string) {
  const { server } = await gatewayOf(this);
  await create(this, gatewayConfig(server.url, account));
  assert.equal(this.get('parsian-error'), undefined);
});

Given('a Parsian adapter using proxy {string}', async function (this: ScenarioContext, proxy: string) {
  const { server } = await gatewayOf(this);
  const config = gatewayConfig(proxy === 'gateway' ? 'http://pec.invalid' : server.url, 'merchant-1');
  if (proxy === 'gateway') config.PROXIES = { http: server.url, https: server.url };
  await create(this, config);
  assert.equal(this.get('parsian-error'), undefined);
});

Given('the global Parsian login account is {string}', function (this: ScenarioContext, account: string) {
  this.store('parsian-account', account);
});

Given('Parsian debug logging is captured', function (this: ScenarioContext) {
  const lines: string[] = [];
  const prototype = Logger.prototype as unknown as Record<string, unknown>;
  const original = prototype['debug'];
  prototype['debug'] = (message: unknown) => {
    lines.push(String(message));
  };
  this.onCleanup(() => {
    prototype['debug'] = original;
  });
  this.store('parsian-logs', lines);
});

Given('the Parsian WSDL download fails with a timeout', async function (this: ScenarioContext) {
  (await gatewayOf(this)).wsdlHangs = true;
});

Given('the Parsian gateway answers {string} with:', async function (this: ScenarioContext, operation: string, table: DataTable) {
  const fields = Object.entries(table.hashes()[0] as Record<string, string>)
    .map(([name, value]) => `<${name}>${value}</${name}>`)
    .join('');
  const service = SERVICES[operation] as string;
  const body = `<${operation}Response xmlns="${namespaceOf(service)}"><${operation}Result>${fields}</${operation}Result></${operation}Response>`;
  (await gatewayOf(this)).script.set(operation, { status: 200, body: soapReply(body) });
});

Given('the Parsian gateway raises a SOAP fault on {string}', async function (this: ScenarioContext, operation: string) {
  const fault = '<soap:Fault><faultcode>soap:Server</faultcode><faultstring>gateway is down</faultstring></soap:Fault>';
  (await gatewayOf(this)).script.set(operation, { status: 500, body: soapReply(fault) });
});

Given(
  'the Parsian gateway answers {string} with a document type declaration',
  async function (this: ScenarioContext, operation: string) {
    const body = `<!DOCTYPE x [<!ENTITY secret SYSTEM "file:///etc/hostname">]><a>&secret;</a>`;
    (await gatewayOf(this)).script.set(operation, { status: 200, body });
  },
);

const FAILURES: Record<string, GatewayAnswer> = {
  'connection error': 'drop',
  timeout: 'hang',
  'gateway status error': { status: 502, body: 'Bad Gateway' },
  'an unreadable reply': { status: 200, body: '<soap:Envelope>' },
};

Given(
  /^the Parsian gateway fails with (.+) on "(\w+)"$/,
  async function (this: ScenarioContext, failure: string, operation: string) {
    const answer = FAILURES[failure];
    assert.ok(answer !== undefined, failure);
    const gateway = await gatewayOf(this);
    gateway.script.set(operation, answer);
    if (answer === 'hang') {
      const config = gatewayConfig(gateway.server.url, 'merchant-1');
      config.TIMEOUT = 0.3;
      await create(this, config);
    }
  },
);

When('I create a Parsian adapter while the WSDL is unreachable', async function (this: ScenarioContext) {
  const config = gatewayConfig((await gatewayOf(this)).server.url, 'merchant-1');
  config.TIMEOUT = 0.3;
  await create(this, config);
});

When('I create a Parsian adapter with no login account', async function (this: ScenarioContext) {
  await create(this, gatewayConfig((await gatewayOf(this)).server.url, ''));
});

When('I create a Parsian adapter from global config', async function (this: ScenarioContext) {
  const { url } = (await gatewayOf(this)).server;
  const config = ParsianTestConfig.load({ env: {
    PARSIAN_SHAPARAK__LOGIN_ACCOUNT: this.require<string>('parsian-account'),
    PARSIAN_SHAPARAK__PAYMENT_WSDL_URL: `${url}/sale?wsdl`,
    PARSIAN_SHAPARAK__CONFIRM_WSDL_URL: `${url}/confirm?wsdl`,
    PARSIAN_SHAPARAK__REVERSAL_WSDL_URL: `${url}/reversal?wsdl`,
  } });
  await create(this, config.PARSIAN_SHAPARAK);
  assert.equal(this.get('parsian-error'), undefined);
});

const REQUESTS: Record<string, (adapter: ParsianShaparakPaymentAdapter) => Promise<unknown>> = {
  SalePaymentRequest: (adapter) =>
    adapter.initiatePayment(
      ParsianPaymentRequestDto.validate({ amount: 50000, orderId: 1001, callbackUrl: 'https://shop.example.com/back' }),
    ),
  ConfirmPayment: (adapter) => adapter.confirmPayment(ParsianConfirmRequestDto.validate({ token: 987654 })),
  ConfirmPaymentWithAmount: (adapter) =>
    adapter.confirmPaymentWithAmount(ParsianConfirmWithAmountRequestDto.validate({ token: 987654, orderId: 1001, amount: 50000 })),
  ReversalRequest: (adapter) => adapter.reversePayment(ParsianReverseRequestDto.validate({ token: 987654 })),
};

When('I call Parsian {string}', async function (this: ScenarioContext, operation: string) {
  const request = REQUESTS[operation];
  assert.ok(request !== undefined, operation);
  await call(this, () => request(adapterOf(this)));
});

When(
  'I initiate a Parsian payment of {int} for order {int} with callback {string}',
  async function (this: ScenarioContext, amount: number, orderId: number, callbackUrl: string) {
    await call(this, () => adapterOf(this).initiatePayment(ParsianPaymentRequestDto.validate({ amount, orderId, callbackUrl })));
  },
);

When('I confirm Parsian token {int}', async function (this: ScenarioContext, token: number) {
  await call(this, () => adapterOf(this).confirmPayment(ParsianConfirmRequestDto.validate({ token })));
});

When(
  'I confirm Parsian token {int} for order {int} and amount {int}',
  async function (this: ScenarioContext, token: number, orderId: number, amount: number) {
    await call(this, () =>
      adapterOf(this).confirmPaymentWithAmount(ParsianConfirmWithAmountRequestDto.validate({ token, orderId, amount })),
    );
  },
);

When('I reverse Parsian token {int}', async function (this: ScenarioContext, token: number) {
  await call(this, () => adapterOf(this).reversePayment(ParsianReverseRequestDto.validate({ token })));
});

const DTOS: Record<string, [{ validate(plain: object): unknown }, Record<string, unknown>]> = {
  'payment request': [ParsianPaymentRequestDto, { amount: 100, orderId: 1, callbackUrl: 'https://a.example/cb' }],
  'confirm request': [ParsianConfirmRequestDto, { token: 1 }],
  'reverse request': [ParsianReverseRequestDto, { token: 1 }],
  'amount confirm': [ParsianConfirmWithAmountRequestDto, { token: 1, orderId: 1, amount: 100 }],
};

async function build(world: ScenarioContext, request: string, changes: Record<string, unknown>): Promise<void> {
  const [dto, valid] = DTOS[request] as (typeof DTOS)[string];
  world.store('parsian-error', await captureError(() => dto.validate({ ...valid, ...changes })));
}

When(
  /^I build a Parsian (payment request|confirm request|reverse request|amount confirm) with (\w+) (-?\d+)$/,
  async function (this: ScenarioContext, request: string, field: string, value: string) {
    await build(this, request, { [field === 'order_id' ? 'orderId' : field]: Number(value) });
  },
);

When('I build a Parsian payment request whose callback is {string}', async function (this: ScenarioContext, callbackUrl: string) {
  await build(this, 'payment request', { callbackUrl });
});

When('I close the Parsian adapter', function (this: ScenarioContext) {
  adapterOf(this).close();
});

When('I use the Parsian adapter as a context manager', async function (this: ScenarioContext) {
  const { server } = await gatewayOf(this);
  const app = await NestFactory.createApplicationContext(
    ParsianIpgModule.forRoot({ config: gatewayConfig(server.url, 'merchant-1') }),
    { logger: false },
  );
  this.store('parsian-adapter', app.get(ParsianShaparakPaymentAdapter));
  await app.close();
});

Then('the Parsian HTTP client is closed', function (this: ScenarioContext) {
  assert.ok(adapterOf(this).closed);
});

Then(
  'the Parsian initiation response has token {int} and status {int}',
  function (this: ScenarioContext, token: number, status: number) {
    assert.equal(resultOf(this)['token'], token);
    assert.equal(resultOf(this)['status'], status);
  },
);

Then('the Parsian initiation response has no token and status {int}', function (this: ScenarioContext, status: number) {
  assert.equal(resultOf(this)['token'], undefined);
  assert.equal(resultOf(this)['status'], status);
});

Then('the Parsian initiation response has message {string}', function (this: ScenarioContext, message: string) {
  assert.equal(resultOf(this)['message'], message);
});

Then(
  /^the Parsian (?:confirmation|amount confirmation) response has status (-?\d+) and rrn (\d+)$/,
  function (this: ScenarioContext, status: string, rrn: string) {
    assert.equal(resultOf(this)['status'], Number(status));
    assert.equal(resultOf(this)['rrn'], Number(rrn));
  },
);

Then('the Parsian confirmation response has status {int} and no rrn', function (this: ScenarioContext, status: number) {
  assert.equal(resultOf(this)['status'], status);
  assert.equal(resultOf(this)['rrn'], undefined);
  assert.equal(resultOf(this)['cardNumberMasked'], undefined);
});

Then('the Parsian confirmation response has card {string} and token {int}', function (this: ScenarioContext, card: string, token: number) {
  assert.equal(resultOf(this)['cardNumberMasked'], card);
  assert.equal(resultOf(this)['token'], token);
});

Then('the Parsian reversal response has status {int} and message {string}', function (this: ScenarioContext, status: number, message: string) {
  assert.equal(resultOf(this)['status'], status);
  assert.equal(resultOf(this)['message'], message);
});

function unescapeXml(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

Then(
  'the Parsian gateway received {string} on the {string} service with:',
  async function (this: ScenarioContext, operation: string, service: string, table: DataTable) {
    const { server } = await gatewayOf(this);
    const calls = server.requests.filter((request) => request.method === 'POST' && operationOf(request) === operation);
    assert.equal(calls.length, 1);
    const [received] = calls as [GatewayRequest];
    assert.equal(received.path, `/${service}`);
    assert.equal(received.headers['soapaction'], `"${namespaceOf(service)}/${operation}"`);
    for (const [name, value] of Object.entries(table.hashes()[0] as Record<string, string>)) {
      const sent = new RegExp(`<${name}>([^<]*)</${name}>`).exec(received.body)?.[1];
      assert.equal(unescapeXml(sent ?? ''), value, name);
    }
  },
);

Then('the Parsian call fails with {string}', function (this: ScenarioContext, name: string) {
  assert.equal(errorName(this.require<unknown>('parsian-error')), name);
});

Then('the Parsian failure carries resource type {string}', function (this: ScenarioContext, resourceType: string) {
  assert.equal(this.require<BaseError>('parsian-error').details?.['resourceType'], resourceType);
});

Then('the Parsian failure was caused by a SOAP fault', function (this: ScenarioContext) {
  assert.equal((this.require<UnavailableError>('parsian-error').cause as Error).name, 'SoapFaultError');
});

Then('the Parsian request is rejected as invalid', function (this: ScenarioContext) {
  const error = this.require<unknown>('parsian-error');
  assert.ok(error instanceof InvalidArgumentError && !(error instanceof InternalError));
});

Then(
  'the Parsian SOAP transport times operations and WSDL loads out after {int} seconds and {word} the proxy',
  async function (this: ScenarioContext, seconds: number, proxyUse: string) {
    assert.equal(new ParsianShaparakConfigSection().TIMEOUT, seconds);
    const { server } = await gatewayOf(this);
    assert.equal(server.requests.length, 3);
    assert.ok(server.requests.every((request) => request.target.startsWith('http://pec.invalid/') === (proxyUse === 'uses')));
  },
);

Then(
  'the Parsian debug logs contain neither {string} nor {string} but do name order {int}',
  function (this: ScenarioContext, secret: string, token: string, orderId: number) {
    const logs = this.require<string[]>('parsian-logs').join('\n');
    assert.ok(!logs.includes(secret) && !logs.includes(token), logs);
    assert.ok(logs.includes(`order_id=${orderId}`), logs);
  },
);
