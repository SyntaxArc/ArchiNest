import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ClsModule } from 'nestjs-cls';
import { RequestContext } from '@archinest/observability';
import type { ScenarioContext } from './scenario_context.js';

export async function createRequestContext(world: ScenarioContext): Promise<RequestContext> {
  const moduleRef = await Test.createTestingModule({
    imports: [ClsModule.forRoot({ global: true })],
    providers: [RequestContext],
  }).compile();
  await moduleRef.init();
  world.onCleanup(() => moduleRef.close());
  return moduleRef.get(RequestContext);
}

export interface HttpResult {
  status: number;
  headers: Headers;
  body: unknown;
}

export async function listen(world: ScenarioContext, app: INestApplication): Promise<void> {
  await app.listen(0, 'localhost');
  const { port } = app.getHttpServer().address() as { port: number };
  world.store('http-base', `http://localhost:${port}`);
  world.onCleanup(() => app.close());
}

export async function request(world: ScenarioContext, path: string, headers: Record<string, string> = {}): Promise<HttpResult> {
  const response = await fetch(`${world.require<string>('http-base')}${path}`, { headers });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = text;
  }
  const result = { status: response.status, headers: response.headers, body };
  world.store('http-result', result);
  return result;
}
