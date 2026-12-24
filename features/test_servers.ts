import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Body, Controller, Get, Injectable, Module, Param, Post, Query, UseGuards, ValidationPipe } from '@nestjs/common';
import type { DynamicModule, INestApplication, Type } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost, NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ApplicationExceptionFilter, DomainExceptionFilter, LanguageType, requestValidationError } from '@archinest/core';
import { IsInt, IsString, Max } from 'class-validator';
import { AllRoles, BearerTokenExtractor, CurrentUser, KeycloakAuthGuard, Public, Roles, RolesGuard, Scopes, getAuthenticatedActor } from '@archinest/keycloak';
import type { AuthenticatedUser, KeycloakRequestLike } from '@archinest/keycloak';
import type { ScenarioContext } from './scenario_context.js';
import { createDomainError } from './test_helpers.js';

export interface FakeReply {
  status?: number;
  body?: unknown;
}

export interface FakeRequest {
  method: string;
  path: string;
  body: string;
  authorization: string | undefined;
}

export type FakeHandler = (request: FakeRequest) => FakeReply;

export class FakeKeycloakServer {
  readonly requests: { method: string; path: string }[] = [];
  private readonly handlers = new Map<string, FakeHandler>();
  private server: Server | undefined;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((incoming, outgoing) => this.handle(incoming, outgoing));
    await new Promise<void>((resolve) => this.server?.listen(0, 'localhost', resolve));
    this.url = `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server === undefined) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  on(method: string, path: string, handler: FakeHandler | FakeReply): void {
    this.handlers.set(`${method} ${path}`, typeof handler === 'function' ? handler : () => handler);
  }

  count(method: string, path: string): number {
    return this.requests.filter((request) => request.method === method && request.path === path).length;
  }

  private handle(incoming: IncomingMessage, outgoing: ServerResponse): void {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
      const method = incoming.method ?? 'GET';
      const path = new URL(incoming.url ?? '/', 'http://localhost').pathname;
      this.requests.push({ method, path });
      const handler = this.handlers.get(`${method} ${path}`);
      const reply = handler === undefined ? { status: 404, body: { error: 'no handler' } } : handler({ method, path, body: Buffer.concat(chunks).toString('utf8'), authorization: incoming.headers.authorization });
      outgoing.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
      outgoing.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
    });
  }
}

@Controller('demo')
export class DemoController {
  @Get('context')
  context(): { id: string } {
    return { id: getAuthenticatedActor().id };
  }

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

export async function startGuardedApp(
  world: ScenarioContext,
  keycloakModule: DynamicModule,
  controllers: Type[] = [DemoController, AdminController, ManualController],
): Promise<string> {
  const moduleRef = await Test.createTestingModule({
    imports: [keycloakModule],
    controllers,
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


class ProfileRequest {
  @IsString()
  name!: string;

  @IsInt()
  @Max(150)
  age!: number;
}

const profileValidation = new ValidationPipe({ expectedType: ProfileRequest, exceptionFactory: requestValidationError });

@Controller('raise')
class RaiseController {
  @Post('profile')
  profile(@Body(profileValidation) body: unknown): unknown {
    return body;
  }

  @Get('invalid/:name')
  invalid(@Param('name') name: string, @Query('value') value: string): never {
    throw createDomainError(name, { phoneNumber: value, email: value, nationalCode: value });
  }

  @Get('unexpected/plain')
  plain(): never {
    throw new Error('internal secret detail');
  }

  @Get(':name')
  raise(@Param('name') name: string, @Query('details') details?: string): never {
    throw createDomainError(name, details === undefined ? undefined : { reference: details, requirements: ['a digit'] });
  }
}

@Module({ controllers: [RaiseController] })
class ErrorHandlingModule {}

export interface RunningApp {
  app: INestApplication;
  origin: string;
}

export async function startErrorHandlingApp(): Promise<RunningApp> {
  const app = await NestFactory.create(ErrorHandlingModule, { logger: false });
  const language = (request: unknown): LanguageType =>
    (request as { query: Record<string, unknown> }).query['lang'] === 'FA' ? LanguageType.Fa : LanguageType.En;
  app.useGlobalFilters(new ApplicationExceptionFilter(app.get(HttpAdapterHost), { language }));
  await app.listen(0, 'localhost');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, origin: `http://localhost:${port}` };
}

export async function startThrowingApp(world: ScenarioContext, raise: () => never): Promise<void> {
  @Controller()
  class ThrowingController {
    @Get('boom')
    boom(): never {
      return raise();
    }
  }
  @Module({ controllers: [ThrowingController] })
  class ThrowingModule {}
  const app: INestApplication = await NestFactory.create(ThrowingModule, { logger: false });
  app.useGlobalFilters(new DomainExceptionFilter(app.get(HttpAdapterHost)));
  await app.listen(0, 'localhost');
  world.onCleanup(async () => {
    await app.close();
  });
  const address = app.getHttpServer().address() as AddressInfo;
  world.store('http-url', `http://localhost:${address.port}`);
}
