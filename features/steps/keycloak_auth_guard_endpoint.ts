import { applyDecorators, Controller, Get, Req } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import {
  CurrentActor,
  CurrentOwner,
  CurrentUser,
  KeycloakModule,
  RequireOrganization,
  RequirePermissions,
  ResourceOwner,
} from '@archinest/keycloak';
import type { AuthenticatedUser, KeycloakRequestLike, PermissionPair } from '@archinest/keycloak';
import { KeycloakConfigSection, resolveOwner } from '@archinest/core';
import type { Actor, Owner } from '@archinest/core';
import { httpGet, startGuardedApp } from '../test_servers.js';
import type { HttpReply } from '../test_servers.js';
import type { ScenarioContext } from '../scenario_context.js';
import { configOf, mockOf } from './keycloak_adapter_steps.js';
import type { KeycloakOverrides } from './keycloak_adapter_steps.js';

export interface GuardOptions {
  permissions?: PermissionPair[];
  resourceType?: string;
  param?: string;
  adminRoles?: string[];
  requireOrganization?: boolean;
  defaultRequireOrganization?: boolean;
  cacheTtlSeconds?: number;
  pathParams?: Record<string, string>;
}

export function guardOptions(world: ScenarioContext): GuardOptions {
  if (!world.has('kc.guard')) world.store('kc.guard', {});
  return world.require<GuardOptions>('kc.guard');
}

function decorators(options: GuardOptions): MethodDecorator[] {
  const list: MethodDecorator[] = [];
  if (options.permissions !== undefined) list.push(RequirePermissions(...options.permissions));
  if (options.resourceType !== undefined || options.param !== undefined) {
    list.push(
      ResourceOwner({
        resourceType: options.resourceType ?? '',
        param: options.param ?? '',
        ...(options.adminRoles === undefined ? {} : { adminRoles: options.adminRoles }),
      }),
    );
  }
  if (options.requireOrganization !== undefined) list.push(RequireOrganization(options.requireOrganization));
  return list;
}

function guardedController(world: ScenarioContext): Type {
  const options = guardOptions(world);
  const names = Object.keys(options.pathParams ?? {});
  const path = ['guarded', ...names.map((name) => `:${name}`)].join('/');
  const guards = applyDecorators(...decorators(options));

  @Controller()
  class GuardedController {
    @Get(path)
    @guards
    guarded(@CurrentUser() user: AuthenticatedUser): Record<string, unknown> {
      return { sub: user.sub, username: user.username };
    }

    @Get('owner')
    @guards
    owner(@Req() request: KeycloakRequestLike): Owner {
      const user = request.user as AuthenticatedUser;
      world.store('kc.guard.user', user);
      return resolveOwner(user);
    }

    @Get('parties')
    @guards
    parties(@CurrentActor() actor: Actor, @CurrentOwner() owner: Owner): { actor: Actor; owner: Owner } {
      return { actor, owner };
    }

    @Get('organizations')
    @guards
    organizations(@CurrentUser() user: AuthenticatedUser): Record<string, unknown> {
      world.store('kc.guard.user', user);
      return { organizations: user.organizations, selected: user.selectedOrganization ?? null };
    }
  }
  return GuardedController;
}

function mockConfig({ ADMIN, TOKEN_VALIDATION, ...settings }: KeycloakOverrides): Partial<KeycloakConfigSection> {
  const section = new KeycloakConfigSection();
  Object.assign(section.ADMIN, ADMIN);
  Object.assign(section.TOKEN_VALIDATION, TOKEN_VALIDATION);
  return { ...settings, ADMIN: section.ADMIN, TOKEN_VALIDATION: section.TOKEN_VALIDATION };
}

async function startResourceApp(world: ScenarioContext): Promise<string> {
  const options = guardOptions(world);
  const required = options.defaultRequireOrganization;
  const ttl = options.cacheTtlSeconds;
  const clientId = world.has('kc.clientId') ? world.require<string>('kc.clientId') : undefined;
  const overrides: KeycloakOverrides = {
    TOKEN_VALIDATION: { REQUIRE_ORGANIZATION: required ?? false },
    ...(ttl === undefined ? {} : { REMOTE_CACHE_TTL_SECONDS: ttl }),
    ...(clientId === undefined ? {} : { CLIENT_ID: clientId, CLIENT_SECRET_KEY: 'cov-secret' }),
  };
  const module = world.has('kc.mock')
    ? KeycloakModule.forTesting({ mock: mockOf(world), registerGuards: true, config: mockConfig(overrides) })
    : KeycloakModule.forRoot({
        config: configOf(world, overrides),
        registerGuards: true,
      });
  return startGuardedApp(world, module, [guardedController(world)]);
}

export function accessTokenOf(world: ScenarioContext, username: string): string {
  return world.require<string>(`kc.token.${username}`);
}

export async function callGuarded(world: ScenarioContext, path: string, accessToken?: string): Promise<void> {
  try {
    if (!world.has('kc.guard.url')) world.store('kc.guard.url', await startResourceApp(world));
    const url = world.require<string>('kc.guard.url');
    const headers: Record<string, string> = accessToken === undefined ? {} : { authorization: `Bearer ${accessToken}` };
    world.store('kc.guard.reply', await httpGet(url, path, headers));
  } catch (error) {
    world.store('kc.guard.failure', error);
  }
}

export function guardReply(world: ScenarioContext): HttpReply {
  return world.require<HttpReply>('kc.guard.reply');
}

export function guardedPath(world: ScenarioContext): string {
  return ['/guarded', ...Object.values(guardOptions(world).pathParams ?? {})].join('/');
}
