import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { BaseError, resolveOwner } from '@archinest/core';
import type { Actor, OrganizationClaim, Organizations, Owner, OwnershipContext } from '@archinest/core';
import { authenticatedActor, authenticatedOwner, AuthenticatedUser } from '@archinest/keycloak';
import type { ScenarioContext } from '../scenario_context.js';

const SUB = '11111111-1111-4111-8111-111111111111';
const ORGANIZATION = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const ADMIN = '44444444-4444-4444-8444-444444444444';

const DETAILS: OrganizationClaim = { id: ORGANIZATION, domain: 'acme.test', plan: ['team'] };

const CLAIMS: Record<string, Organizations> = {
  none: {},
  selected: { acme: DETAILS },
  aliases: { acme: {} },
  multiple: { acme: { id: ORGANIZATION }, other: { id: OTHER } },
  mixed: { acme: { id: ORGANIZATION }, other: {} },
};

const SELECTIONS: Record<string, OrganizationClaim | undefined> = {
  none: undefined,
  selected: DETAILS,
  other: { id: OTHER },
  'missing-id': {},
};

const CHAINS: Record<string, unknown> = {
  direct: undefined,
  user: { sub: ADMIN },
  client: { client_id: 'service-client' },
  nested: { client_id: 'service-client', act: { sub: ADMIN } },
};

interface Caller {
  context: OwnershipContext;
  claims: Record<string, unknown>;
}

function caller(world: ScenarioContext): Caller | undefined {
  return world.get('kc.caller') as Caller | undefined;
}

function requestUser(world: ScenarioContext): AuthenticatedUser | undefined {
  const known = caller(world);
  if (known === undefined) return undefined;
  const { selectedOrganization, userInfo } = known.context;
  return AuthenticatedUser.fromClaims(known.claims).withSession({ selectedOrganization, userInfo });
}

function attempt(world: ScenarioContext, resolve: () => void): void {
  try {
    resolve();
  } catch (error) {
    world.store('kc.ownershipError', error);
  }
}

Given(
  'an ownership context with scope {string} and organizations {string} and selection {string}',
  function (this: ScenarioContext, scope: string, organizations: string, selection: string) {
    const claims = CLAIMS[organizations] ?? {};
    const userInfo = { sub: SUB, preferred_username: 'owner', email: 'owner@example.com' };
    this.store('kc.caller', {
      context: {
        sub: SUB,
        scopes: scope.split(' '),
        organizations: claims,
        selectedOrganization: SELECTIONS[selection],
        userInfo,
      },
      claims: { ...userInfo, scope, ...(organizations === 'none' ? {} : { organization: claims }) },
    } satisfies Caller);
  },
);

Given('no keycloak auth context is set', function (this: ScenarioContext) {
  this.store('kc.caller', undefined);
});

Given('the acting chain is {string}', function (this: ScenarioContext, chain: string) {
  const known = caller(this);
  assert.ok(known);
  if (CHAINS[chain] !== undefined) known.claims['act'] = CHAINS[chain];
});

Given('the ownership context has an impersonating actor', function (this: ScenarioContext) {
  const known = caller(this);
  assert.ok(known);
  known.claims['act'] = CHAINS['user'];
});

Given('only raw UserInfo contains an organization claim', function (this: ScenarioContext) {
  const known = caller(this);
  assert.ok(known);
  known.context = { ...known.context, rawOrganizationClaim: ['acme'] };
});

When('I resolve the authenticated owner explicitly', function (this: ScenarioContext) {
  const known = caller(this);
  assert.ok(known);
  attempt(this, () => this.store('kc.owner', resolveOwner(known.context)));
});

When('I resolve the owner through the request context', function (this: ScenarioContext) {
  attempt(this, () => this.store('kc.owner', authenticatedOwner(requestUser(this))));
});

When('I resolve the authenticated actor', function (this: ScenarioContext) {
  attempt(this, () => this.store('kc.actor', authenticatedActor(requestUser(this))));
});

When('I resolve the authenticated actor and owner together', function (this: ScenarioContext) {
  attempt(this, () => {
    const user = requestUser(this);
    const actor = authenticatedActor(user);
    this.store('kc.owner', authenticatedOwner(user));
    this.store('kc.actor', actor);
  });
});

Then('the actor is {string} with identifier {string}', function (this: ScenarioContext, type: string, identifier: string) {
  assert.deepEqual(this.require<Actor>('kc.actor'), { id: identifier, type });
});

Then('the resolved owner is {string} with UUID {string}', function (this: ScenarioContext, type: string, identifier: string) {
  const owner = this.require<Owner>('kc.owner');
  assert.equal(owner.type, type);
  assert.equal(owner.ownerId, identifier);
  if (type === 'USER') {
    assert.equal(owner.organization, undefined);
    assert.equal(owner.user?.['preferred_username'], 'owner');
  } else {
    assert.equal(owner.user, undefined);
    assert.equal(owner.organization?.domain, 'acme.test');
    assert.deepEqual(owner.organization?.['plan'], ['team']);
  }
});

Then('the resolved owner is immutable', function (this: ScenarioContext) {
  assert.ok(Object.isFrozen(this.require<Owner>('kc.owner')));
});

Then('ownership resolution fails with {string}', function (this: ScenarioContext, kind: string) {
  const error = this.get('kc.ownershipError');
  assert.ok(error instanceof BaseError, 'ownership resolution did not fail');
  assert.equal(error.httpStatus, kind === 'UNAUTHENTICATED' ? 401 : 403);
});

When('I construct an ownership context with malformed {string}', function (this: ScenarioContext, field: string) {
  const invalid = { id: 'invalid' };
  const context: OwnershipContext = {
    sub: field === 'user UUID' ? 'invalid' : SUB,
    scopes: ['openid'],
    organizations: field === 'user UUID' ? {} : { acme: invalid },
    selectedOrganization: field === 'user UUID' ? undefined : invalid,
  };
  attempt(this, () => resolveOwner(context));
});

Then('the ownership context fails UUID validation', function (this: ScenarioContext) {
  const error = this.get('kc.ownershipError');
  assert.ok(error instanceof BaseError);
  assert.equal(error.httpStatus, 401);
  assert.match(String(error.details?.['reason']), /UUID/);
});

Given('a decoded token without an act claim', function (this: ScenarioContext) {
  this.store('kc.decoded', { sub: SUB });
});

Given('a decoded token with act sub {string} nested under act client {string}', function (this: ScenarioContext, sub: string, client: string) {
  this.store('kc.decoded', { sub: SUB, act: { sub, act: { client_id: client } } });
});

When('the auth context is built', function (this: ScenarioContext) {
  const claims = this.require<Record<string, unknown>>('kc.decoded');
  this.store('kc.built', AuthenticatedUser.fromClaims(claims).withSession({ token: 'tok-123' }));
});

Then('the auth context is not impersonated', function (this: ScenarioContext) {
  const user = this.require<AuthenticatedUser>('kc.built');
  assert.equal(user.isImpersonated, false);
  assert.equal(user.currentActor, undefined);
});

Then('the auth context is impersonated by {string}', function (this: ScenarioContext, sub: string) {
  const user = this.require<AuthenticatedUser>('kc.built');
  assert.ok(user.isImpersonated);
  assert.deepEqual(user.currentActor, { id: sub, type: 'USER' });
});

Then('the actor chain has {int} entries', function (this: ScenarioContext, count: number) {
  assert.equal(this.require<AuthenticatedUser>('kc.built').actorChain.length, count);
});

Then('the propagation headers carry the bearer token', function (this: ScenarioContext) {
  assert.deepEqual(this.require<AuthenticatedUser>('kc.built').propagationHeaders(), { Authorization: 'Bearer tok-123' });
});
