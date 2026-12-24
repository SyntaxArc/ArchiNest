import assert from 'node:assert/strict';
import type { OutgoingHttpHeaders, Server } from 'node:http';
import { Given, Then, When } from '@cucumber/cucumber';
import type { INestApplication } from '@nestjs/common';
import { AppUtils, ConfigError, CorsConfigSection } from '@archinest/core';
import { captureError, parseSettings } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { AppTestModule, HttpTestConfig, send, serve } from '../test_http_apps.js';
import type { Reply } from '../test_http_apps.js';

async function keep(world: ScenarioContext, reply: Promise<Reply>): Promise<void> {
  world.store('reply', await reply);
}

function reply(world: ScenarioContext): Reply {
  return world.require<Reply>('reply');
}

function preflight(world: ScenarioContext, headers: OutgoingHttpHeaders): Promise<void> {
  return keep(world, send(world, 'OPTIONS', '/test', headers));
}

const ALLOWED_ORIGIN = 'https://example.com';

When('a NestJS app is created', async function (this: ScenarioContext) {
  await serve(this, AppTestModule);
});

Given('a NestJS app', async function (this: ScenarioContext) {
  await serve(this, AppTestModule);
});

Given(
  'a NestJS app with the project name {string}, the docs URL {string} and the OpenAPI URL {string}',
  async function (this: ScenarioContext, name: string, docsUrl: string, openApiUrl: string) {
    await serve(this, AppTestModule, (config) => {
      Object.assign(config.HTTP, { PROJECT_NAME: name, DOCS_URL: docsUrl, OPENAPI_URL: openApiUrl });
    });
  },
);

Given('a NestJS app built from the settings {string}', async function (this: ScenarioContext, settings: string) {
  const { HTTP } = HttpTestConfig.load({ env: parseSettings(settings) });
  const { SERVE_HOST: _host, SERVE_PORT: _port, ...fields } = HTTP;
  this.store('app', await serve(this, AppTestModule, (config) => Object.assign(config.HTTP, fields)));
});

When('I request the path {string}', async function (this: ScenarioContext, path: string) {
  await keep(this, send(this, 'GET', path));
});

interface OpenApiDocument {
  info: { title: string };
  paths: Record<string, Record<string, { responses: Record<string, unknown> }> | undefined>;
}

function openApi(world: ScenarioContext): OpenApiDocument {
  return JSON.parse(reply(world).text) as OpenApiDocument;
}

Then('the OpenAPI document should have the title {string}', function (this: ScenarioContext, title: string) {
  assert.equal(openApi(this).info.title, title);
});

Then('the OpenAPI document should describe the common error responses of {string}', function (this: ScenarioContext, route: string) {
  const [method = '', path = ''] = route.split(' ');
  const statuses = Object.keys(openApi(this).paths[path]?.[method.toLowerCase()]?.responses ?? {});
  for (const status of ['400', '500', '503']) assert.ok(statuses.includes(status), `${status} is not described`);
});

Then('the response should not have the header {string}', function (this: ScenarioContext, name: string) {
  assert.equal(reply(this).headers[name], undefined);
});

Then('the server should keep idle connections for {int} seconds', function (this: ScenarioContext, seconds: number) {
  assert.equal((this.require<INestApplication>('app').getHttpServer() as Server).keepAliveTimeout, seconds * 1000);
});

Given('a NestJS app with default CORS settings', async function (this: ScenarioContext) {
  await serve(this, AppTestModule, (config) => {
    config.HTTP.CORS = new CorsConfigSection();
  });
});

Then('the response should allow any origin without credentials', function (this: ScenarioContext) {
  assert.equal(reply(this).headers['access-control-allow-origin'], '*');
  assert.equal(reply(this).headers['access-control-allow-credentials'], undefined);
});

Given('a NestJS app with CORS configuration', async function (this: ScenarioContext) {
  await serve(this, AppTestModule);
});

Given(
  'a NestJS form endpoint with request body limit {int} and form field limit {int}',
  async function (this: ScenarioContext, bytes: number, fields: number) {
    await serve(this, AppTestModule, (config) => {
      config.HTTP.MAX_BODY_SIZE = bytes;
      config.HTTP.FORM_LIMITS.MAX_FIELDS = fields;
    });
  },
);

Given('a NestJS route with tag {string} and name {string}', function (this: ScenarioContext, tag: string, name: string) {
  this.store('route', { tag, name });
});

Given('a NestJS app with GZip middleware enabled', async function (this: ScenarioContext) {
  await serve(this, AppTestModule, (config) => {
    config.HTTP.GZIP.IS_ENABLED = true;
  });
});

Given('a NestJS app with TrustedHost middleware enabled for {string}', async function (this: ScenarioContext, host: string) {
  this.store('trusted-host', host);
  await serve(this, AppTestModule, (config) => {
    config.HTTP.TRUSTED_HOST.IS_ENABLED = true;
    config.HTTP.TRUSTED_HOST.ALLOWED_HOSTS = [host];
  });
});

Given('a NestJS app with TrustedHost enabled and no allowed hosts', async function (this: ScenarioContext) {
  await serve(this, AppTestModule, (config) => {
    config.HTTP.TRUSTED_HOST.IS_ENABLED = true;
  });
});

Given(
  /^a NestJS app with HTTPS redirect middleware (enabled|disabled)$/,
  async function (this: ScenarioContext, state: string) {
    await serve(this, AppTestModule, (config) => {
      config.HTTP.HTTPS_REDIRECT.IS_ENABLED = state === 'enabled';
    });
  },
);

When('I submit the URL-encoded form {string}', async function (this: ScenarioContext, body: string) {
  await keep(this, send(this, 'POST', '/form', { 'content-type': 'application/x-www-form-urlencoded' }, body));
});

When('an endpoint raises a {string}', async function (this: ScenarioContext, _name: string) {
  await keep(this, send(this, 'GET', '/error'));
});

When('an endpoint raises a validation error', async function (this: ScenarioContext) {
  await keep(this, send(this, 'POST', '/validate', { 'content-type': 'application/json' }, '{"name":1}'));
});

When('a unique ID is generated', function (this: ScenarioContext) {
  const { tag, name } = this.require<{ tag: string; name: string }>('route');
  this.store('unique-id', AppUtils.uniqueRouteId(tag, name));
});

When('I make a request with origin {string}', async function (this: ScenarioContext, origin: string) {
  await keep(this, send(this, 'GET', '/test', { origin }));
});

When(/^I make a (PUT|DELETE|PATCH|TRACE) request with origin "([^"]*)"$/, async function (this: ScenarioContext, method: string, origin: string) {
  await keep(this, send(this, method, '/test', { origin }));
});

When(
  'I send a request to test endpoint with origin {string} and custom header {string}',
  async function (this: ScenarioContext, origin: string, header: string) {
    await keep(this, send(this, 'GET', '/test', { origin, [header]: 'value' }));
  },
);

When('I make an OPTIONS preflight requesting method {string}', async function (this: ScenarioContext, method: string) {
  await preflight(this, { origin: ALLOWED_ORIGIN, 'access-control-request-method': method });
});

When('I make an OPTIONS preflight requesting header {string}', async function (this: ScenarioContext, header: string) {
  await preflight(this, {
    origin: ALLOWED_ORIGIN,
    'access-control-request-method': 'GET',
    'access-control-request-headers': header,
  });
});

When(
  'I send a POST request to test endpoint with origin {string} and custom content-type {string}',
  async function (this: ScenarioContext, origin: string, type: string) {
    await keep(this, send(this, 'POST', '/test', { origin, 'content-type': type }, ''));
  },
);

When(
  /^I make an OPTIONS preflight (without Origin header|without Access-Control-Request-Method header|with invalid Origin)$/,
  async function (this: ScenarioContext, kind: string) {
    const headers: Record<string, OutgoingHttpHeaders> = {
      'without Origin header': { 'access-control-request-method': 'GET' },
      'without Access-Control-Request-Method header': { origin: ALLOWED_ORIGIN },
      'with invalid Origin': { origin: 'https://invalid.com', 'access-control-request-method': 'GET' },
    };
    await preflight(this, headers[kind] ?? {});
  },
);

When('I request the large payload endpoint with gzip accepted', async function (this: ScenarioContext) {
  await keep(this, send(this, 'GET', '/large', { 'accept-encoding': 'gzip' }));
});

When('I request the small payload endpoint with gzip accepted', async function (this: ScenarioContext) {
  await keep(this, send(this, 'GET', '/small', { 'accept-encoding': 'gzip' }));
});

When('I request the test endpoint', async function (this: ScenarioContext) {
  const host = this.get('trusted-host');
  await keep(this, send(this, 'GET', '/test', typeof host === 'string' ? { host } : {}));
});

When('I request the test endpoint with host {string}', async function (this: ScenarioContext, host: string) {
  await keep(this, send(this, 'GET', '/test', { host }));
});

When('I request the test endpoint without following redirects', async function (this: ScenarioContext) {
  await keep(this, send(this, 'GET', '/test'));
});

Then('exception handlers should be registered', async function (this: ScenarioContext) {
  const answer = await send(this, 'GET', '/error');
  assert.equal((JSON.parse(answer.text) as { code?: string }).code, 'INTERNAL_ERROR');
});

Then('the response should return status code {int}', function (this: ScenarioContext, status: number) {
  assert.equal(reply(this).status, status);
});

Then('the response should have status code {int}', function (this: ScenarioContext, status: number) {
  assert.equal(reply(this).status, status);
});

Then('the response media type should be {string}', function (this: ScenarioContext, type: string) {
  assert.equal(String(reply(this).headers['content-type']).split(';')[0], type);
});

Then('the unique ID should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('unique-id'), expected);
});

Then('the app should allow origins {string}', async function (this: ScenarioContext, origin: string) {
  const answer = await send(this, 'GET', '/test', { origin });
  assert.equal(answer.headers['access-control-allow-origin'], origin);
});

Then('the app should have expose headers {string}', async function (this: ScenarioContext, headers: string) {
  const answer = await send(this, 'GET', '/test', { origin: ALLOWED_ORIGIN });
  assert.equal(answer.headers['access-control-expose-headers'], headers.replaceAll(' ', ''));
});

Then('the app should have max age {int}', async function (this: ScenarioContext, maxAge: number) {
  const answer = await send(this, 'OPTIONS', '/test', { origin: ALLOWED_ORIGIN, 'access-control-request-method': 'GET' });
  assert.equal(answer.headers['access-control-max-age'], String(maxAge));
});

Then('the response should NOT have access-control-allow-origin header', function (this: ScenarioContext) {
  assert.equal(reply(this).headers['access-control-allow-origin'], undefined);
});

Then('the response should NOT have access-control-allow-methods header', function (this: ScenarioContext) {
  const allowed = String(reply(this).headers['access-control-allow-methods'] ?? '');
  for (const method of ['PUT', 'DELETE', 'PATCH', 'TRACE', 'CONNECT']) assert.equal(allowed.includes(method), false);
});

Then('the response should NOT have access-control-allow-headers header', function (this: ScenarioContext) {
  const allowed = String(reply(this).headers['access-control-allow-headers'] ?? '');
  for (const header of ['X-Custom-Token', 'X-Api-Key', 'X-Debug', 'Cookie']) assert.equal(allowed.includes(header), false);
});

Then('the custom header should NOT be in access-control-expose-headers', function (this: ScenarioContext) {
  const exposed = String(reply(this).headers['access-control-expose-headers'] ?? '');
  for (const header of ['X-Custom-Token', 'X-Api-Key', 'X-Debug', 'Cookie']) assert.equal(exposed.includes(header), false);
});

Then('the app should not have GZip middleware', async function (this: ScenarioContext) {
  const answer = await send(this, 'GET', '/large', { 'accept-encoding': 'gzip' });
  assert.equal(answer.headers['content-encoding'], undefined);
});

Then('the app should not have TrustedHost middleware', async function (this: ScenarioContext) {
  assert.equal((await send(this, 'GET', '/test', { host: 'evil.com' })).status, 200);
});

Then('the app should not have HTTPS redirect middleware', async function (this: ScenarioContext) {
  assert.equal((await send(this, 'GET', '/test')).status, 200);
});

Then('the response should have content-encoding gzip', function (this: ScenarioContext) {
  assert.equal(reply(this).headers['content-encoding'], 'gzip');
});

Then('the response should not have content-encoding gzip', function (this: ScenarioContext) {
  assert.equal(reply(this).headers['content-encoding'], undefined);
});

Then('the response location should use https scheme', function (this: ScenarioContext) {
  assert.ok(String(reply(this).headers.location).startsWith('https://'));
});

function environmentFrom(value: Record<string, unknown>, prefix = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) =>
      typeof entry === 'object' && entry !== null
        ? Object.entries(environmentFrom(entry as Record<string, unknown>, `${prefix}${key}__`))
        : [[`${prefix}${key}`, String(entry)]],
    ),
  );
}

Then(
  'building a configuration from the following fails with {string}:',
  async function (this: ScenarioContext, reason: string, document: string) {
    const env = environmentFrom(JSON.parse(document) as Record<string, unknown>);
    const error = await captureError(() => HttpTestConfig.load({ env }));
    assert.ok(error instanceof ConfigError);
    assert.ok(error.message.includes(reason), error.message);
  },
);
