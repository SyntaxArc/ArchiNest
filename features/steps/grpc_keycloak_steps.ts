import assert from 'node:assert/strict';
import { KeycloakConfigSection, resolveOwner } from '@archinest/core';
import type { Owner } from '@archinest/core';
import { iterateStreamResult } from '@archinest/grpc';
import { GrpcCurrentOwner, GrpcCurrentUser, GrpcKeycloakAuth } from '@archinest/grpc/keycloak';
import type { GrpcAuthOptions } from '@archinest/grpc/keycloak';
import { OidcPort } from '@archinest/keycloak';
import type { AuthenticatedUser, PermissionPair } from '@archinest/keycloak';
import { Given, Then, When } from '@cucumber/cucumber';
import { status } from '@grpc/grpc-js';
import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { grpcServer, invoke, invokeRepeatingHeaders, startGrpcServer } from '../test_grpc.js';
import type { RpcOutcome, TestMessage } from '../test_grpc.js';
import { adapterOf, currentTokens, currentUserId } from './keycloak_adapter_steps.js';
import { accessTokenOf, guardOptions } from './keycloak_auth_guard_endpoint.js';
import type { ScenarioContext } from '../scenario_context.js';

interface Guarded {
  options: GrpcAuthOptions;
  request: { userId?: string };
  stream: boolean;
  failure?: () => never;
  ttl: number;
  reads: number;
  subject?: string;
  caller?: AuthenticatedUser;
  resolve?: (second: never) => Record<string, unknown>;
  parameter?: () => ParameterDecorator;
  reply?: Record<string, unknown>;
}

function guarded(world: ScenarioContext): Guarded {
  if (!world.has('grpc.guarded')) world.store('grpc.guarded', { options: {}, request: {}, stream: false, ttl: 0, reads: 0 });
  return world.require<Guarded>('grpc.guarded');
}

function oidcFor(world: ScenarioContext): OidcPort {
  const real = adapterOf(world).oidc;
  const state = guarded(world);
  return Object.assign(Object.create(real) as OidcPort, {
    verifyToken: real.verifyToken.bind(real),
    checkPermissionsBatch: real.checkPermissionsBatch.bind(real),
    getUserInfo: async (token: string) => {
      state.reads += 1;
      const info = await real.getUserInfo(token);
      return state.subject === undefined ? info : { ...info, sub: state.subject };
    },
  });
}

function keycloakModule(world: ScenarioContext): DynamicModule {
  class GrpcKeycloakTestModule {}
  Module({})(GrpcKeycloakTestModule);
  const config = new KeycloakConfigSection();
  config.CLIENT_ID = world.has('kc.clientId') ? world.require<string>('kc.clientId') : 'archinest-app';
  config.TOKEN_VALIDATION.REQUIRE_ORGANIZATION = guardOptions(world).defaultRequireOrganization ?? false;
  config.REMOTE_CACHE_TTL_SECONDS = guarded(world).ttl;
  return {
    module: GrpcKeycloakTestModule,
    global: true,
    providers: [
      { provide: KeycloakConfigSection, useValue: config },
      { provide: OidcPort, useValue: oidcFor(world) },
    ],
    exports: [KeycloakConfigSection, OidcPort],
  };
}

async function start(world: ScenarioContext): Promise<void> {
  if (world.has('grpc.server')) return;
  const state = guarded(world);
  const handle = (second: never): void => {
    if (state.resolve === undefined) state.caller = second as AuthenticatedUser;
    else state.reply = state.resolve(second);
    state.failure?.();
  };
  await startGrpcServer(world, {
    imports: [keycloakModule(world)],
    decorators: [GrpcKeycloakAuth(state.options)],
    secondParameter: state.parameter ?? (() => GrpcCurrentUser()),
    behaviour: {
      unary: (_request: TestMessage, second: never) => {
        handle(second);
        return { data: 'handled' };
      },
      serverStream: (_request: TestMessage, second: never) => {
        handle(second);
        return iterateStreamResult([{ data: 'a' }, { data: 'b' }]);
      },
    },
  });
}

async function invokeWith(world: ScenarioContext, metadata: Record<string, string | string[]>): Promise<void> {
  await start(world);
  const state = guarded(world);
  const outcome = await invoke(grpcServer(world).url, state.stream ? 'unary_stream' : 'unary_unary', {
    ...state.request,
    metadata,
  });
  world.store('grpc.outcome', outcome);
}

function invokeGuarded(world: ScenarioContext, token: string | undefined): Promise<void> {
  return invokeWith(world, token === undefined ? {} : { authorization: `Bearer ${token}` });
}

const HTTP_STATUS: ReadonlyMap<number, number> = new Map([
  [status.PERMISSION_DENIED, 403],
  [status.UNAUTHENTICATED, 401],
]);

async function callForReply(world: ScenarioContext, username: string): Promise<void> {
  const state = guarded(world);
  const required = guardOptions(world).requireOrganization;
  if (required !== undefined) state.options.requireOrganization = required;
  await invokeGuarded(world, accessTokenOf(world, username));
  const { error } = outcomeOf(world);
  const code = error === undefined ? 200 : (HTTP_STATUS.get(error.code) ?? 500);
  world.store('kc.guard.reply', { status: code, body: error === undefined ? state.reply : { details: error.details } });
}

Given('the keycloak grpc auth reads the resource from request attribute {string}', function (this: ScenarioContext, name: string) {
  assert.equal(name, 'user_id');
  guarded(this).options.resourceAttributeName = 'userId';
});

Given('the keycloak auth grpc request attribute {string} is the id of the current user', function (this: ScenarioContext, _name: string) {
  guarded(this).request.userId = currentUserId(this);
});

Given('the keycloak auth grpc request attribute {string} is {string}', function (this: ScenarioContext, _name: string, value: string) {
  guarded(this).request.userId = value;
});

Given('the keycloak grpc auth treats {string} as an admin role', function (this: ScenarioContext, role: string) {
  guarded(this).options.adminRoles = [role];
});

Given('the keycloak grpc auth requires any of roles {string}', function (this: ScenarioContext, roles: string) {
  guarded(this).options.requiredRoles = roles.split(',');
});

Given('the keycloak grpc auth requires all of roles {string}', function (this: ScenarioContext, roles: string) {
  Object.assign(guarded(this).options, { requiredRoles: roles.split(','), allRolesRequired: true });
});

Given('Keycloak UserInfo reports subject {string}', function (this: ScenarioContext, subject: string) {
  guarded(this).subject = subject;
});

Given('the keycloak auth grpc handler is a response stream', function (this: ScenarioContext) {
  guarded(this).stream = true;
});

Given('the keycloak auth grpc handler aborts the call itself', function (this: ScenarioContext) {
  guarded(this).failure = () => {
    throw new RpcException({ code: status.RESOURCE_EXHAUSTED, message: 'handler quota' });
  };
});

Given('the keycloak auth grpc handler crashes with a runtime failure', function (this: ScenarioContext) {
  guarded(this).failure = () => {
    throw new Error('boom');
  };
});

Given('the keycloak auth remote cache TTL is {int} seconds', function (this: ScenarioContext, seconds: number) {
  guarded(this).ttl = seconds;
});

When('the keycloak auth grpc handler is invoked with the current access token', async function (this: ScenarioContext) {
  await invokeGuarded(this, currentTokens(this).accessToken);
});

When('the keycloak auth grpc handler is invoked without metadata', async function (this: ScenarioContext) {
  await invokeGuarded(this, undefined);
});

When('the keycloak auth grpc handler is invoked with bearer token {string}', async function (this: ScenarioContext, token: string) {
  await invokeGuarded(this, token);
});

function outcomeOf(world: ScenarioContext): RpcOutcome {
  return world.require<RpcOutcome>('grpc.outcome');
}

Then(
  'the keycloak auth grpc handler ran as user {string} with roles including {string}',
  function (this: ScenarioContext, username: string, role: string) {
    assert.equal(outcomeOf(this).error, undefined, outcomeOf(this).error?.details);
    const { caller } = guarded(this);
    assert.equal(caller?.username, username);
    assert.ok(caller.realmRoles.includes(role));
  },
);

Then('the keycloak auth grpc handler returned {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(outcomeOf(this).messages.join(','), expected);
});

Then('the keycloak auth grpc handler did not run', function (this: ScenarioContext) {
  assert.equal(guarded(this).caller, undefined);
});

Then('the keycloak auth error should not expose {string}', function (this: ScenarioContext, text: string) {
  assert.ok(!(outcomeOf(this).error?.message ?? '').includes(text));
});

Then('Keycloak UserInfo was read {int} times', function (this: ScenarioContext, times: number) {
  assert.equal(outcomeOf(this).error, undefined, outcomeOf(this).error?.details);
  assert.equal(guarded(this).reads, times);
});

Given('the keycloak grpc auth requires permissions {string}', function (this: ScenarioContext, permissions: string) {
  guarded(this).options.requiredPermissions = permissions.split(',').map((item) => item.split('#') as unknown as PermissionPair);
});

When('the organization grpc guard is called for user {string}', async function (this: ScenarioContext, username: string) {
  guarded(this).resolve = (second: never) => {
    const user = second as AuthenticatedUser;
    this.store('kc.guard.user', user);
    const body = { organizations: user.organizations, selected: user.selectedOrganization ?? null };
    return JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  };
  await callForReply(this, username);
});

When('the grpc endpoint resolves ownership using {string} for user {string}', async function (this: ScenarioContext, resolver: string, username: string) {
  const state = guarded(this);
  if (resolver === 'explicit') {
    state.resolve = (second: never) => ({ ...resolveOwner(second as AuthenticatedUser) });
  } else {
    state.parameter = () => GrpcCurrentOwner();
    state.resolve = (second: never) => ({ ...(second as Owner) });
  }
  await callForReply(this, username);
});

When('the keycloak auth grpc handler is invoked with the bearer access token of user {string}', async function (this: ScenarioContext, username: string) {
  await invokeGuarded(this, accessTokenOf(this, username));
});

When('the keycloak auth grpc handler is invoked with the raw access token of user {string}', async function (this: ScenarioContext, username: string) {
  await invokeWith(this, { authorization: accessTokenOf(this, username) });
});

When(
  'the keycloak auth grpc handler is invoked with the access token of user {string} under authorization scheme {string}',
  async function (this: ScenarioContext, username: string, scheme: string) {
    await invokeWith(this, { authorization: `${scheme} ${accessTokenOf(this, username)}` });
  },
);

When('the keycloak auth grpc handler is invoked with metadata key {string} value {string}', async function (this: ScenarioContext, key: string, value: string) {
  await invokeWith(this, { [key]: value });
});

When(
  'the keycloak auth grpc handler is invoked with a conflicting bearer token {string} next to the access token of user {string}',
  async function (this: ScenarioContext, other: string, username: string) {
    await start(this);
    const outcome = await invokeRepeatingHeaders(grpcServer(this).url, [
      ['authorization', `Bearer ${accessTokenOf(this, username)}`],
      ['authorization', `Bearer ${other}`],
    ]);
    this.store('grpc.outcome', outcome);
  },
);

Then('the keycloak auth servicer context was aborted with status {string}', function (this: ScenarioContext, name: keyof typeof status) {
  assert.equal(outcomeOf(this).error?.code, status[name], outcomeOf(this).error?.details);
});

Then('the keycloak auth call was answered without an error', function (this: ScenarioContext) {
  assert.equal(outcomeOf(this).error, undefined, outcomeOf(this).error?.details);
});
