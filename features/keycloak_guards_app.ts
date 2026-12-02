import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import type { DynamicModule, INestApplication, Type } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DomainExceptionFilter } from '@archinest/core';
import {
  AllRoles,
  BearerTokenExtractor,
  CurrentUser,
  KeycloakAuthGuard,
  Public,
  Roles,
  RolesGuard,
  Scopes,
} from '@archinest/keycloak';
import type { AuthenticatedUser, KeycloakRequestLike } from '@archinest/keycloak';
import type { ScenarioContext } from './scenario_context.js';

@Controller('demo')
export class DemoController {
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser): { sub: string; username: string | undefined } {
    return { sub: user.sub, username: user.username };
  }

  @Get('actor')
  actor(@CurrentUser('actorId') actorId: string): { actorId: string } {
    return { actorId };
  }

  @Public()
  @Get('open')
  open(): { open: boolean } {
    return { open: true };
  }

  @Roles('admin', 'auditor')
  @Get('any-role')
  anyRole(): { ok: boolean } {
    return { ok: true };
  }

  @AllRoles('admin', 'user')
  @Get('all-roles')
  allRoles(): { ok: boolean } {
    return { ok: true };
  }

  @Scopes('email', 'profile')
  @Get('scoped')
  scoped(): { ok: boolean } {
    return { ok: true };
  }

  @Scopes('reports:write')
  @Get('missing-scope')
  missingScope(): { ok: boolean } {
    return { ok: true };
  }

  @Roles('reports:read')
  @Get('client-role')
  clientRole(): { ok: boolean } {
    return { ok: true };
  }

  @Public()
  @Get('public-user')
  publicUser(@CurrentUser() user: AuthenticatedUser): { sub: string } {
    return { sub: user.sub };
  }
}

@Roles('admin')
@Controller('admin-only')
export class AdminController {
  @Get()
  index(): { ok: boolean } {
    return { ok: true };
  }

  @Public()
  @Get('health')
  health(): { ok: boolean } {
    return { ok: true };
  }
}

@Controller('manual')
@UseGuards(KeycloakAuthGuard, RolesGuard)
export class ManualController {
  @Roles('admin')
  @Get()
  index(): { ok: boolean } {
    return { ok: true };
  }
}

@Injectable()
export class CookieTokenExtractor extends BearerTokenExtractor {
  override extract(request: KeycloakRequestLike): string | undefined {
    const header = request.headers['x-access-token'];
    return (Array.isArray(header) ? header[0] : header) ?? super.extract(request);
  }
}

export interface HttpReply {
  status: number;
  body: Record<string, unknown> | undefined;
}

export async function startGuardedApp(world: ScenarioContext, keycloakModule: DynamicModule): Promise<string> {
  const moduleRef = await Test.createTestingModule({
    imports: [keycloakModule],
    controllers: [DemoController, AdminController, ManualController],
    providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }],
  }).compile();
  const app: INestApplication = moduleRef.createNestApplication();
  await app.listen(0, 'localhost');
  world.onCleanup(() => app.close());
  const url = await app.getUrl();
  world.store('guards.url', url.replace('[::1]', 'localhost'));
  return world.require<string>('guards.url');
}

export async function httpGet(url: string, path: string, headers: Record<string, string> = {}): Promise<HttpReply> {
  const response = await fetch(`${url}${path}`, { headers });
  const text = await response.text();
  return { status: response.status, body: text === '' ? undefined : (JSON.parse(text) as Record<string, unknown>) };
}

export type ExtractorType = Type<BearerTokenExtractor>;
