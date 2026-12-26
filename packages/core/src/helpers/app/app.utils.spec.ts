import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Body, Controller, Get, Logger, Module, Param, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { IsString } from 'class-validator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseConfig } from '../../configs/base.config.js';
import { BaseDto } from '../../models/dtos/base.dto.js';
import { NotFoundError } from '../../models/errors/resource.errors.js';
import { AppUtils } from './app.utils.js';
import { APPLICATION_LOGGER } from './application-logger.js';

class GreetingDto extends BaseDto {
  @IsString()
  name!: string;
}

let release: (() => void) | undefined;

@Controller('greetings')
class GreetingController {
  @Get('slow')
  async slow(): Promise<string> {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return 'done';
  }

  @Get(':id')
  find(@Param('id') id: string): never {
    throw new NotFoundError({ resourceType: 'greeting', id });
  }

  @Post()
  create(@Body() dto: GreetingDto): GreetingDto {
    return dto;
  }
}

@Module({ controllers: [GreetingController] })
class GreetingModule {}

const apps: INestApplication[] = [];

async function start(env: Record<string, string>): Promise<string> {
  const config = BaseConfig.load({ env: { APP_NAME: 'greeter', HTTP__SERVE_HOST: '127.0.0.1', HTTP__SERVE_PORT: '0', ...env } });
  const app = await AppUtils.createHttpApp(GreetingModule, config, { nest: { logger: false } });
  apps.push(app);
  await AppUtils.listen(app, config);
  return `http://127.0.0.1:${((app.getHttpServer() as Server).address() as AddressInfo).port}`;
}

function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

beforeEach(() => {
  release = undefined;
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  BaseConfig.clearGlobal();
  vi.restoreAllMocks();
});

describe('AppUtils.createHttpApp', () => {
  it('reads the global configuration when none is given', async () => {
    BaseConfig.setGlobal(BaseConfig.load({ env: { APP_NAME: 'greeter', HTTP__API_PREFIX: 'api' } }));

    const app = await AppUtils.createHttpApp(GreetingModule, undefined, { nest: { logger: false } });
    apps.push(app);
    await app.listen(0, '127.0.0.1');
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;

    expect((await post(`http://127.0.0.1:${port}/api/greetings`, { name: 'a' })).status).toBe(201);
    expect((await post(`http://127.0.0.1:${port}/greetings`, { name: 'a' })).status).toBe(404);
  });

  it('strips strings, ignores unknown keys and reports violations', async () => {
    const url = await start({});

    const created = await post(`${url}/greetings`, { name: ' Ada ', extra: true });
    const rejected = await post(`${url}/greetings`, { name: 3 });

    expect(await created.json()).toEqual({ name: 'Ada' });
    expect(rejected.status).toBe(422);
    expect(await rejected.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('answers an application error in the configured language', async () => {
    const url = await start({ LANGUAGE: 'EN' });

    const response = await fetch(`${url}/greetings/7`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND', message: 'Requested resource not found: greeting' });
  });

  it('serves no documentation until it is asked for', async () => {
    const url = await start({});

    expect((await fetch(`${url}/docs`)).status).toBe(404);
    expect((await fetch(`${url}/openapi.json`)).status).toBe(404);
  });

  it('serves the document with the common error responses, and Swagger UI', async () => {
    const url = await start({ HTTP__DOCS_URL: '/docs', HTTP__OPENAPI_URL: '/openapi.json', HTTP__PROJECT_NAME: 'Greeter' });

    const page = await fetch(`${url}/docs`);
    const document = (await (await fetch(`${url}/openapi.json`)).json()) as {
      info: { title: string };
      paths: Record<string, Record<string, { operationId: string; responses: object }>>;
    };
    const operation = document.paths['/greetings']?.['post'];

    expect(page.headers.get('content-type')).toContain('text/html');
    expect(document.info.title).toBe('Greeter');
    expect(operation?.operationId).toBe('Greeting-create');
    expect(Object.keys(operation?.responses ?? {})).toEqual(expect.arrayContaining(['201', '400', '500', '503']));
  });

  it('serves only the document when only OPENAPI_URL is set', async () => {
    const url = await start({ HTTP__OPENAPI_URL: '/openapi.json' });

    const response = await fetch(`${url}/openapi.json`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('hands the messages of Nest to the logger that the application registers', async () => {
    const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

    @Module({ providers: [{ provide: APPLICATION_LOGGER, useValue: logger }] })
    class LoggedModule {}

    try {
      apps.push(await AppUtils.createHttpApp(LoggedModule, BaseConfig.load({ env: { APP_NAME: 'greeter' } })));

      expect(logger.log).toHaveBeenCalledWith('Starting Nest application...', 'NestFactory');
    } finally {
      Logger.overrideLogger(false);
    }
  });

  it('starts an application that registers no logger', async () => {
    Logger.overrideLogger(false);
    const exit = vi.spyOn(process, 'exit');

    apps.push(await AppUtils.createHttpApp(GreetingModule, BaseConfig.load({ env: { APP_NAME: 'greeter' } })));

    expect(exit).not.toHaveBeenCalled();
  });

  it('keeps the logger of the Nest options', async () => {
    const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

    @Module({ providers: [{ provide: APPLICATION_LOGGER, useValue: logger }] })
    class LoggedModule {}

    const config = BaseConfig.load({ env: { APP_NAME: 'greeter' } });
    apps.push(await AppUtils.createHttpApp(LoggedModule, config, { nest: { logger: false } }));

    expect(logger.log).not.toHaveBeenCalled();
  });

  it('logs every request without its query string', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const url = await start({});

    await (await fetch(`${url}/greetings/7?token=secret`)).text();

    await vi.waitFor(() => {
      expect(log).toHaveBeenCalledWith('127.0.0.1 - "GET /greetings/7 HTTP/1.1" 404');
    });
  });

  it('leaves out the access log and the headers that are switched off', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const url = await start({ HTTP__ACCESS_LOG: 'false', HTTP__DATE_HEADER: 'false', HTTP__SERVER_HEADER: 'false' });

    const response = await fetch(`${url}/greetings/7`);

    expect(response.headers.get('date')).toBeNull();
    expect(response.headers.get('x-powered-by')).toBeNull();
    expect(log.mock.calls.flat().filter((line) => String(line).includes('GET /'))).toEqual([]);
  });

  it('turns requests above the concurrency limit away', async () => {
    const url = await start({ HTTP__LIMITS__CONCURRENCY: '1' });

    const slow = fetch(`${url}/greetings/slow`);
    await vi.waitFor(() => {
      expect(release).toBeTypeOf('function');
    });
    const refused = await fetch(`${url}/greetings/7`);
    release?.();

    expect(refused.status).toBe(503);
    expect((await slow).status).toBe(200);
    expect((await fetch(`${url}/greetings/7`)).status).toBe(404);
  });
});
