import assert from 'node:assert/strict';
import { KeycloakConfigSection } from '@archinest/core';
import { iterateStreamResult } from '@archinest/grpc';
import { GrpcCurrentUser, GrpcKeycloakAuth } from '@archinest/grpc/keycloak';
import type { GrpcAuthOptions } from '@archinest/grpc/keycloak';
import { OidcPort } from '@archinest/keycloak';
import type { AuthenticatedUser } from '@archinest/keycloak';
import { Given, Then, When } from '@cucumber/cucumber';
import { status } from '@grpc/grpc-js';
import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { grpcServer, invoke, startGrpcServer } from '../test_grpc.js';
import type { RpcOutcome, TestMessage } from '../test_grpc.js';
import { adapterOf, currentTokens, currentUserId } from './keycloak_adapter_steps.js';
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
  config.CLIENT_ID = 'archinest-app';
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
  const handle = (user: AuthenticatedUser): void => {
    state.caller = user;
    state.failure?.();
  };
  await startGrpcServer(world, {
    imports: [keycloakModule(world)],
    decorators: [GrpcKeycloakAuth(state.options)],
    secondParameter: () => GrpcCurrentUser(),
    behaviour: {
      unary: (request: TestMessage, user: AuthenticatedUser) => {
        handle(user);
        return { data: request.data };
      },
      serverStream: (_request: TestMessage, user: AuthenticatedUser) => {
        handle(user);
        return iterateStreamResult([{ data: 'a' }, { data: 'b' }]);
      },
    },
  });
}

async function invokeGuarded(world: ScenarioContext, token: string | undefined): Promise<void> {
  await start(world);
  const state = guarded(world);
  const outcome = await invoke(grpcServer(world).url, state.stream ? 'unary_stream' : 'unary_unary', {
    ...state.request,
    metadata: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
  world.store('grpc.outcome', outcome);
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

Then('the keycloak auth call was answered with status {string}', function (this: ScenarioContext, name: keyof typeof status) {
  assert.equal(outcomeOf(this).error?.code, status[name], outcomeOf(this).error?.details);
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
