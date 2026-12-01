import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { DEFAULT_REQUEST_ID_HEADER, RequestContext, currentRequestContext, pickRequestId } from '@archinest/observability';
import { captureError } from '../support/test-helpers.js';
import type { ScenarioContext } from '../support/world.js';

function service(world: ScenarioContext): RequestContext {
  return world.require<RequestContext>('request-context');
}

When('I pick a request id from the header value {string}', function (this: ScenarioContext, header: string) {
  this.store('picked-id', pickRequestId(header));
});

When('I pick a request id from the header list {string}', function (this: ScenarioContext, headers: string) {
  this.store('picked-id', pickRequestId(headers.split(',')));
});

When('I pick a request id from a missing header', function (this: ScenarioContext) {
  this.store('picked-id', pickRequestId(undefined));
});

When('I set an actor outside a request context', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => service(this).setActor({ id: 'user-1' })));
});

When('I set an attribute outside a request context', async function (this: ScenarioContext) {
  this.store('error', await captureError(() => service(this).setAttribute('tenant', 'acme')));
});

When('I run inside a request context seeded with id {string} and actor {string}', function (this: ScenarioContext, requestId: string, actor: string) {
  service(this).run(() => {
    service(this).setAttribute('tenant', 'acme');
    this.store('snapshot', service(this).snapshot());
    this.store('ambient-snapshot', currentRequestContext());
    this.store('inner-id', service(this).run(() => service(this).requestId, { requestId: 'ignored-inner' }));
    this.store('inside-active', service(this).isActive);
  }, { requestId, actor: { id: actor, type: 'service' } });
});

Then('the picked request id should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<string>('picked-id'), expected);
});

Then('the picked request id should be a generated UUID', function (this: ScenarioContext) {
  assert.match(this.require<string>('picked-id'), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

Then('the default request id header should be {string}', function (this: ScenarioContext, header: string) {
  assert.equal(DEFAULT_REQUEST_ID_HEADER, header);
});

Then('the request context should be inactive with no request id, actor or snapshot', function (this: ScenarioContext) {
  const requests = service(this);
  assert.equal(requests.isActive, false);
  assert.equal(requests.requestId, undefined);
  assert.equal(requests.actor, undefined);
  assert.deepEqual(requests.snapshot(), {});
  assert.deepEqual(currentRequestContext(), {});
});

Then('the context error should mention {string}', function (this: ScenarioContext, text: string) {
  const error = this.get('error');
  assert.ok(error instanceof Error);
  assert.ok(error.message.includes(text), error.message);
});

Then('the request context snapshot should hold request id {string}, actor id {string}, actor type {string} and tenant {string}', function (this: ScenarioContext, id: string, actor: string, type: string, tenant: string) {
  assert.deepEqual(this.require('snapshot'), { request_id: id, actor_id: actor, actor_type: type, tenant });
  assert.deepEqual(this.require('ambient-snapshot'), this.require('snapshot'));
  assert.equal(this.require('inside-active'), true);
});

Then('a nested run should keep the outer request id {string}', function (this: ScenarioContext, id: string) {
  assert.equal(this.require('inner-id'), id);
});
