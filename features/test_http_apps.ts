import { request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Body, Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { AppUtils, BaseConfig, InternalError } from '@archinest/core';
import { IsString } from 'class-validator';
import type { ScenarioContext } from './scenario_context.js';

export class HttpTestConfig extends BaseConfig {}

export interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
}

class NamePayload {
  @IsString()
  name!: string;
}

@Controller()
class AppController {
  @Get('test')
  test(): { status: string } {
    return { status: 'ok' };
  }

  @Get('large')
  large(): { data: string } {
    return { data: 'x'.repeat(2000) };
  }

  @Get('small')
  small(): { status: string } {
    return { status: 'ok' };
  }

  @Post('form')
  @HttpCode(200)
  form(@Body() body: unknown): unknown {
    return body;
  }

  @Get('error')
  error(): never {
    throw new InternalError();
  }

  @Post('validate')
  validate(@Body() payload: unknown): unknown {
    return payload;
  }
}

Reflect.defineMetadata('design:paramtypes', [NamePayload], AppController.prototype, 'validate');

@Module({ controllers: [AppController] })
export class AppTestModule {}

export async function serve(
  world: ScenarioContext,
  rootModule: new () => unknown,
  configure: (config: BaseConfig) => void = () => {},
): Promise<INestApplication> {
  const config = new HttpTestConfig();
  config.HTTP.SERVE_HOST = '127.0.0.1';
  config.HTTP.SERVE_PORT = 0;
  config.HTTP.CORS.ALLOW_ORIGINS = ['https://example.com'];
  config.HTTP.CORS.ALLOW_CREDENTIALS = true;
  config.HTTP.CORS.ALLOW_METHODS = ['GET', 'POST'];
  config.HTTP.CORS.ALLOW_HEADERS = ['Content-Type', 'Authorization'];
  config.HTTP.CORS.EXPOSE_HEADERS = ['X-Total-Count', 'X-Request-ID'];
  configure(config);
  const app = await AppUtils.createHttpApp(rootModule, config, { nest: { logger: false, forceCloseConnections: true } });
  await AppUtils.listen(app, config);
  world.onCleanup(() => app.close());
  world.store('app-port', (app.getHttpServer().address() as AddressInfo).port);
  return app;
}

export function send(
  world: ScenarioContext,
  method: string,
  path: string,
  headers: OutgoingHttpHeaders = {},
  body?: string,
): Promise<Reply> {
  const port = world.require<number>('app-port');
  const length = body === undefined ? {} : { 'content-length': Buffer.byteLength(body) };
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest({ host: '127.0.0.1', port, method, path, headers: { ...headers, ...length } }, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        resolve({ status: incoming.statusCode ?? 0, headers: incoming.headers, text: Buffer.concat(chunks).toString('utf8') });
      });
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}
