import assert from 'node:assert/strict';
import type { ArgumentsHost } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError, DomainExceptionFilter, toErrorBody } from '@archinest/core';
import type { ErrorResponseBody } from '@archinest/core';
import { domainErrorClass } from '../test_helpers.js';
import { startThrowingApp } from '../test_servers.js';
import type { ScenarioContext } from '../scenario_context.js';

interface Reply {
  body: ErrorResponseBody;
  status: number;
}

interface HttpAnswer {
  status: number;
  body: Record<string, unknown>;
}

function parseDetails(text: string): Record<string, unknown> | undefined {
  return text === 'none' ? undefined : (JSON.parse(text) as Record<string, unknown>);
}

function detailsOf(body: { details?: unknown }, expected: string): void {
  if (expected === 'absent') assert.equal(body.details, undefined);
  else assert.deepEqual(body.details, JSON.parse(expected));
}

function errorBody(world: ScenarioContext): ErrorResponseBody {
  return world.require<ErrorResponseBody>('error-body');
}

When(
  /^the error body of a (\w+) with message "([^"]*)" and details (.+) is built$/,
  function (this: ScenarioContext, name: string, message: string, details: string) {
    const error = new (domainErrorClass(name))(parseDetails(details), { message });
    this.store('error-body', toErrorBody(error));
  },
);

When(
  /^the error body of a (\w+) with code "([^"]+)" is built$/,
  function (this: ScenarioContext, name: string, code: string) {
    this.store('error-body', toErrorBody(new (domainErrorClass(name))(undefined, { code })));
  },
);

Given('a filter over a fake HTTP adapter', function (this: ScenarioContext) {
  const replies: Reply[] = [];
  const response = {};
  const host = {
    httpAdapter: {
      reply: (_res: unknown, replyBody: ErrorResponseBody, status: number): void => {
        replies.push({ body: replyBody, status });
      },
    },
  } as unknown as HttpAdapterHost;
  const filter = new DomainExceptionFilter(host);
  const argumentsHost = { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost;
  this.store('fake-replies', replies);
  this.store('fake-catch', (error: BaseError) => filter.catch(error, argumentsHost));
});

When(
  /^the filter catches an? (\w+) with details (\{.*\}) and code "([^"]+)"$/,
  function (this: ScenarioContext, name: string, details: string, code: string) {
    const raise = this.require<(error: BaseError) => void>('fake-catch');
    raise(new (domainErrorClass(name))(parseDetails(details), { code }));
  },
);

When(/^the filter catches an? (\w+) without details$/, function (this: ScenarioContext, name: string) {
  this.require<(error: BaseError) => void>('fake-catch')(new (domainErrorClass(name))());
});

When(
  /^the filter catches an? (\w+) with the message "([^"]*)" and details (\{.*\})$/,
  function (this: ScenarioContext, name: string, message: string, details: string) {
    this.require<(error: BaseError) => void>('fake-catch')(new (domainErrorClass(name))(parseDetails(details), { message }));
  },
);

Given(
  /^a Nest application whose route throws an? (\w+) with details (.+)$/,
  async function (this: ScenarioContext, name: string, details: string) {
    const raise = (): never => {
      throw new (domainErrorClass(name))(parseDetails(details));
    };
    await startThrowingApp(this, raise);
  },
);

Given('a Nest application whose route throws a plain Error', async function (this: ScenarioContext) {
  await startThrowingApp(this, () => {
    throw new Error('plain failure');
  });
});

When('the client requests the route', async function (this: ScenarioContext) {
  const response = await fetch(`${this.require<string>('http-url')}/boom`);
  const parsed = (await response.json()) as Record<string, unknown>;
  this.store('http-answer', { status: response.status, body: parsed } satisfies HttpAnswer);
});

Then('the body status is {int}', function (this: ScenarioContext, status: number) {
  assert.equal(errorBody(this).statusCode, status);
});

Then('the body code is {string}', function (this: ScenarioContext, code: string) {
  assert.equal(errorBody(this).code, code);
});

Then('the body message is {string}', function (this: ScenarioContext, message: string) {
  assert.equal(errorBody(this).message, message);
});

Then('the body details are {}', function (this: ScenarioContext, expected: string) {
  detailsOf(errorBody(this), expected);
});

Then('the adapter replied once with status {int}', function (this: ScenarioContext, status: number) {
  const replies = this.require<Reply[]>('fake-replies');
  assert.equal(replies.length, 1);
  assert.equal(replies[0]?.status, status);
});

Then(/^the reply body is (\{.*\})$/, function (this: ScenarioContext, expected: string) {
  assert.deepEqual(this.require<Reply[]>('fake-replies')[0]?.body, JSON.parse(expected));
});

Then('the HTTP status is {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.require<HttpAnswer>('http-answer').status, status);
});

Then('the HTTP body has code {string}', function (this: ScenarioContext, code: string) {
  assert.equal(this.require<HttpAnswer>('http-answer').body['code'], code);
});

Then('the HTTP body has no code', function (this: ScenarioContext) {
  assert.equal(this.require<HttpAnswer>('http-answer').body['code'], undefined);
});

Then('the HTTP body details are {}', function (this: ScenarioContext, expected: string) {
  detailsOf(this.require<HttpAnswer>('http-answer').body, expected);
});
