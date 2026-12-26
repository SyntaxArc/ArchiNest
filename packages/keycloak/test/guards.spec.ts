import 'reflect-metadata';
import {
  DomainExceptionFilter,
  KeycloakConfigSection,
  Public as CorePublic,
} from '@archinest/core';
import { Controller, Get, Injectable, UseGuards } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost, NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AllRoles,
  AttackDetectionPort,
  AuthenticatedUser,
  BearerTokenExtractor,
  ClientsPort,
  CurrentUser,
  extractBearerToken,
  GroupsPort,
  KeycloakAdapter,
  KeycloakAuthGuard,
  KeycloakMock,
  KeycloakModule,
  KeycloakPort,
  KeycloakTokenExtractor,
  OidcPort,
  Public,
  RealmsPort,
  RequiredActionsPort,
  RoleMappingsPort,
  Roles,
  RolesGuard,
  RolesPort,
  Scopes,
  SessionsPort,
  UsersPort,
} from '../src/index.js';
import type { KeycloakRequestLike } from '../src/index.js';

const USER_ID = '00000000-0000-4000-8000-000000000042';

@Controller('demo')
class DemoController {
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

  @AllRoles('admin', 'auditor')
  @Get('all-roles')
  allRoles(): { ok: boolean } {
    return { ok: true };
  }

  @Scopes('reports:read', 'reports:write')
  @Get('scoped')
  scoped(): { ok: boolean } {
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
class AdminController {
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
class ManualController {
  @Roles('admin')
  @Get()
  index(): { ok: boolean } {
    return { ok: true };
  }
}

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(
  module = KeycloakModule.forTesting({ registerGuards: true }),
  mock?: KeycloakMock,
): Promise<{ url: string; mock: KeycloakMock }> {
  const moduleRef = await Test.createTestingModule({
    imports: [module],
    controllers: [DemoController, AdminController, ManualController],
    providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0, '127.0.0.1');
  return { url: await app.getUrl(), mock: mock ?? moduleRef.get(KeycloakMock) };
}

async function get(url: string, path: string, token?: string): Promise<{ status: number; body: any }> {
  const response = await fetch(`${url}${path}`, token === undefined ? {} : { headers: { authorization: `Bearer ${token}` } });
  const text = await response.text();
  return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
}

describe('KeycloakAuthGuard registered globally', () => {
  it('rejects requests without a token with a stable body', async () => {
    const { url } = await start();

    const response = await get(url, '/demo/me');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ statusCode: 401, code: 'KEYCLOAK_MISSING_TOKEN', message: 'Bearer token required' });
  });

  it('rejects invalid, expired and malformed credentials', async () => {
    const { url, mock } = await start();

    const expired = await get(url, '/demo/me', await mock.issueToken({ sub: 'u', expiresInSeconds: -10 }));
    const garbage = await get(url, '/demo/me', 'garbage');
    const wrongScheme = await fetch(`${url}/demo/me`, { headers: { authorization: 'Basic abc' } });

    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe('KEYCLOAK_TOKEN_EXPIRED');
    expect(garbage.status).toBe(401);
    expect(garbage.body.code).toBe('KEYCLOAK_INVALID_TOKEN');
    expect(wrongScheme.status).toBe(401);
  });

  it('lets a valid token through and exposes the typed user and actor id', async () => {
    const { url, mock } = await start();
    const token = await mock.issueToken({ sub: USER_ID, username: 'alice' });

    expect((await get(url, '/demo/me', token)).body).toEqual({ sub: USER_ID, username: 'alice' });
    expect((await get(url, '/demo/actor', token)).body).toEqual({ actorId: USER_ID });
  });

  it('skips authentication for @Public handlers and classes', async () => {
    const { url } = await start();

    expect((await get(url, '/demo/open')).body).toEqual({ open: true });
    expect((await get(url, '/admin-only/health')).body).toEqual({ ok: true });
  });

  it('shares @Public with the core, so a route of another package can be public', () => {
    expect(Public).toBe(CorePublic);
  });

  it('fails a handler that needs the user when the route is public', async () => {
    const { url } = await start();

    expect((await get(url, '/demo/public-user')).status).toBe(401);
  });
});

describe('subject', () => {
  it('refuses a token whose subject is not a UUID', async () => {
    const { url, mock } = await start();

    expect((await get(url, '/demo/me', await mock.issueToken({ sub: 'user-42' }))).status).toBe(401);
  });
});

describe('remote token validation', () => {
  const loggedOutStatus = async (isRemote: boolean): Promise<number> => {
    const mock = new KeycloakMock();
    const module = KeycloakModule.forTesting({ mock, registerGuards: true, config: { TOKEN_VALIDATION: validation(isRemote) } });
    const { url } = await start(module, mock);
    await mock.users.create({ username: 'ada', password: 'secret' });
    const tokens = await mock.oidc.getToken('ada', 'secret');
    const headers = { authorization: `Bearer ${tokens.accessToken}` };
    expect((await fetch(`${url}/demo/me`, { headers })).status).toBe(200);
    await mock.oidc.logout(tokens.refreshToken as string);
    return (await fetch(`${url}/demo/me`, { headers })).status;
  };
  const validation = (isRemote: boolean): KeycloakConfigSection['TOKEN_VALIDATION'] =>
    Object.assign(new KeycloakConfigSection().TOKEN_VALIDATION, { IS_REMOTE_ENABLED: isRemote });

  it('refuses a logged-out token by default', async () => {
    expect(await loggedOutStatus(true)).toBe(401);
  });

  it('keeps the local check only when remote validation is off', async () => {
    expect(await loggedOutStatus(false)).toBe(200);
  });
});

describe('RolesGuard and @Roles/@AllRoles/@Scopes', () => {
  it('allows any of the listed realm roles and rejects others with the missing roles', async () => {
    const { url, mock } = await start();

    const allowed = await get(url, '/demo/any-role', await mock.issueToken({ realmRoles: ['auditor'] }));
    const denied = await get(url, '/demo/any-role', await mock.issueToken({ realmRoles: ['user'] }));

    expect(allowed.status).toBe(200);
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      statusCode: 403,
      code: 'KEYCLOAK_INSUFFICIENT_PERMISSIONS',
      message: 'Insufficient permissions',
      details: { missing: { anyOfRoles: ['admin', 'auditor'] } },
    });
  });

  it('requires all roles for @AllRoles', async () => {
    const { url, mock } = await start();

    const both = await get(url, '/demo/all-roles', await mock.issueToken({ realmRoles: ['admin', 'auditor'] }));
    const one = await get(url, '/demo/all-roles', await mock.issueToken({ realmRoles: ['admin'] }));

    expect(both.status).toBe(200);
    expect(one.status).toBe(403);
    expect(one.body.details).toEqual({ missing: { allOfRoles: ['auditor'] } });
  });

  it('requires every scope', async () => {
    const { url, mock } = await start();

    const full = await get(url, '/demo/scoped', await mock.issueToken({ scopes: ['openid', 'reports:read', 'reports:write'] }));
    const partial = await get(url, '/demo/scoped', await mock.issueToken({ scopes: ['openid', 'reports:read'] }));

    expect(full.status).toBe(200);
    expect(partial.status).toBe(403);
    expect(partial.body.details).toEqual({ missing: { scopes: ['reports:write'] } });
  });

  it('counts client roles of the configured client id', async () => {
    const { url, mock } = await start();

    const own = await get(url, '/demo/client-role', await mock.issueToken({ clientRoles: { [mock.clientId]: ['reports:read'] } }));
    const foreign = await get(url, '/demo/client-role', await mock.issueToken({ clientRoles: { other: ['reports:read'] } }));

    expect(own.status).toBe(200);
    expect(foreign.status).toBe(403);
  });

  it('applies class level roles to every handler and lets @Public override them', async () => {
    const { url, mock } = await start();

    expect((await get(url, '/admin-only', await mock.issueToken({ realmRoles: ['admin'] }))).status).toBe(200);
    expect((await get(url, '/admin-only', await mock.issueToken({ realmRoles: ['user'] }))).status).toBe(403);
    expect((await get(url, '/admin-only/health')).status).toBe(200);
  });

  it('leaves routes without requirements open to any authenticated user', async () => {
    const { url, mock } = await start();

    expect((await get(url, '/demo/me', await mock.issueToken({ sub: USER_ID }))).status).toBe(200);
  });
});

describe('KeycloakModule', () => {
  it('can be used without global registration through @UseGuards', async () => {
    const { url, mock } = await start(KeycloakModule.forTesting());

    expect((await get(url, '/demo/open')).status).toBe(200);
    expect((await get(url, '/demo/any-role', await mock.issueToken({ realmRoles: [] }))).status).toBe(200);
    expect((await get(url, '/demo/me')).status).toBe(401);
    expect((await get(url, '/manual')).status).toBe(401);
    expect((await get(url, '/manual', await mock.issueToken({ realmRoles: ['admin'] }))).status).toBe(200);
    expect((await get(url, '/manual', await mock.issueToken({ realmRoles: [] }))).status).toBe(403);
  });

  it('uses a custom token extractor', async () => {
    @Injectable()
    class HeaderExtractor extends KeycloakTokenExtractor {
      extract(request: KeycloakRequestLike): string | undefined {
        const value = request.headers['x-access-token'];
        return Array.isArray(value) ? value[0] : value;
      }
    }
    const { url, mock } = await start(KeycloakModule.forTesting({ registerGuards: true, tokenExtractor: HeaderExtractor }));

    const response = await fetch(`${url}/demo/actor`, { headers: { 'x-access-token': await mock.issueToken({ sub: USER_ID }) } });

    expect(await response.json()).toEqual({ actorId: USER_ID });
  });

  it('wires the real adapter from configuration with forRoot and forRootAsync', async () => {
    const config = new KeycloakConfigSection();
    config.CLIENT_ID = 'app';

    const sync = await Test.createTestingModule({ imports: [KeycloakModule.forRoot({ config })] }).compile();
    const async = await Test.createTestingModule({
      imports: [KeycloakModule.forRootAsync({ useFactory: () => config })],
    }).compile();

    expect(sync.get(KeycloakPort)).toBeInstanceOf(KeycloakAdapter);
    expect(sync.get(KeycloakConfigSection)).toBe(config);
    expect(sync.get(KeycloakTokenExtractor)).toBeInstanceOf(BearerTokenExtractor);
    expect(async.get(KeycloakPort)).toBeInstanceOf(KeycloakAdapter);
    await sync.close();
    await async.close();
  });

  it('resolves async options through injected providers', async () => {
    @Injectable()
    class ConfigHolder {
      readonly section = Object.assign(new KeycloakConfigSection(), { REALM_NAME: 'from-holder' });
    }
    const moduleRef = await Test.createTestingModule({
      imports: [
        KeycloakModule.forRootAsync({
          imports: [{ module: class HolderModule {}, providers: [ConfigHolder], exports: [ConfigHolder] }],
          inject: [ConfigHolder],
          useFactory: (holder: ConfigHolder) => holder.section,
        }),
      ],
    }).compile();

    expect(moduleRef.get(KeycloakConfigSection).REALM_NAME).toBe('from-holder');
    await moduleRef.close();
  });

  it('exposes the mock through both tokens in testing mode', async () => {
    const mock = new KeycloakMock();
    const moduleRef = await Test.createTestingModule({ imports: [KeycloakModule.forTesting({ mock })] }).compile();

    expect(moduleRef.get(KeycloakPort)).toBe(mock);
    expect(moduleRef.get(KeycloakMock)).toBe(mock);
    expect(moduleRef.get(KeycloakConfigSection).CLIENT_ID).toBe(mock.clientId);
  });

  it('provides every resource port as its own token in real and testing mode', async () => {
    const config = new KeycloakConfigSection();
    const real = await Test.createTestingModule({ imports: [KeycloakModule.forRoot({ config })] }).compile();
    const mock = new KeycloakMock();
    const testing = await Test.createTestingModule({ imports: [KeycloakModule.forTesting({ mock })] }).compile();
    const ports = [
      [OidcPort, 'oidc'],
      [UsersPort, 'users'],
      [SessionsPort, 'sessions'],
      [RolesPort, 'roles'],
      [RoleMappingsPort, 'roleMappings'],
      [GroupsPort, 'groups'],
      [RequiredActionsPort, 'requiredActions'],
      [ClientsPort, 'clients'],
      [RealmsPort, 'realms'],
      [AttackDetectionPort, 'attackDetection'],
    ] as const;

    for (const [port, property] of ports) {
      expect(real.get(port)).toBe(real.get(KeycloakPort)[property]);
      expect(real.get(port)).toBeInstanceOf(port);
      expect(testing.get(port)).toBe(mock[property]);
      expect(testing.get(port)).toBeInstanceOf(port);
    }
    await real.close();
    await testing.close();
  });

  it('runs inside a real application bootstrapped with NestFactory and the global filter', async () => {
    const { Module } = await import('@nestjs/common');
    @Module({ imports: [KeycloakModule.forTesting({ registerGuards: true })], controllers: [DemoController] })
    class AppModule {}
    const created = await NestFactory.create(AppModule, { logger: false });
    created.useGlobalFilters(new DomainExceptionFilter(created.get(HttpAdapterHost)));
    await created.listen(0, '127.0.0.1');
    app = created;

    const response = await get(await created.getUrl(), '/demo/me');

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('KEYCLOAK_MISSING_TOKEN');
  });
});

describe('extractBearerToken', () => {
  it.each([
    [{ authorization: 'Bearer abc.def' }, 'abc.def'],
    [{ authorization: 'bearer   abc  ' }, 'abc'],
    [{ authorization: ['Bearer first', 'Bearer second'] }, 'first'],
    [{ authorization: 'Basic abc' }, undefined],
    [{ authorization: 'Bearer' }, undefined],
    [{ authorization: 'Bearer a b' }, undefined],
    [{}, undefined],
  ])('reads %j', (headers, expected) => {
    expect(extractBearerToken(headers)).toBe(expected);
  });
});
