import type { AddressInfo } from 'node:net';
import { Controller, Get, Module, Param, Query } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { DomainExceptionFilter } from '@archinest/core';
import { createDomainError } from './error_classes.js';

@Controller('raise')
class RaiseController {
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
  app.useGlobalFilters(new DomainExceptionFilter(app.get(HttpAdapterHost)));
  await app.listen(0, 'localhost');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, origin: `http://localhost:${port}` };
}
