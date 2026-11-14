import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { ClsModule } from 'nestjs-cls';
import { beforeEach, describe, expect, it } from 'vitest';
import { RequestContext, currentRequestContext } from './request-context.js';
import { RequestContextMiddleware, pickRequestId } from './request-context.middleware.js';
import { OBSERVABILITY_OPTIONS } from '../observability.tokens.js';
import { ObservabilityConfigSection } from '../configs/index.js';

let context: RequestContext;
let middleware: RequestContextMiddleware;

beforeEach(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [ClsModule.forRoot({ global: true })],
    providers: [
      RequestContext,
      RequestContextMiddleware,
      { provide: OBSERVABILITY_OPTIONS, useValue: { config: new ObservabilityConfigSection(), requestIdHeader: 'X-Correlation-Id' } },
    ],
  }).compile();
  await moduleRef.init();
  context = moduleRef.get(RequestContext);
  middleware = moduleRef.get(RequestContextMiddleware);
});

describe('RequestContext', () => {
  it('is inactive and empty outside a context', () => {
    expect(context.isActive).toBe(false);
    expect(context.requestId).toBeUndefined();
    expect(context.actor).toBeUndefined();
    expect(context.snapshot()).toEqual({});
    expect(currentRequestContext()).toEqual({});
  });

  it('refuses writes outside a context', () => {
    expect(() => context.setActor({ id: 'u' })).toThrow(/active request context/);
    expect(() => context.setAttribute('tenant', 't')).toThrow(/active request context/);
  });

  it('seeds request id, actor and attributes inside run', () => {
    const snapshot = context.run(
      () => {
        context.setAttribute('tenant', 'acme');
        return { snapshot: context.snapshot(), global: currentRequestContext(), actor: context.actor };
      },
      { requestId: 'req-1', actor: { id: 'u-1', type: 'user', roles: ['admin'] } },
    );

    expect(snapshot.snapshot).toEqual({ request_id: 'req-1', actor_id: 'u-1', actor_type: 'user', tenant: 'acme' });
    expect(snapshot.global).toEqual(snapshot.snapshot);
    expect(snapshot.actor?.roles).toEqual(['admin']);
  });

  it('reuses an enclosing context in nested runs', () => {
    context.run(
      () => {
        context.run(() => {
          expect(context.requestId).toBe('outer');
          context.setActor({ id: 'late' });
        }, { requestId: 'inner' });
        expect(context.actor?.id).toBe('late');
      },
      { requestId: 'outer' },
    );
  });

  it('keeps contexts isolated across concurrent runs', async () => {
    const seen = await Promise.all(
      ['a', 'b', 'c'].map((id) =>
        context.run(async () => {
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 10));
          return context.requestId;
        }, { requestId: id }),
      ),
    );

    expect(seen).toEqual(['a', 'b', 'c']);
  });
});

describe('RequestContextMiddleware', () => {
  function respond(): { headers: Record<string, string>; setHeader: (name: string, value: string) => void } {
    const headers: Record<string, string> = {};
    return { headers, setHeader: (name, value) => void (headers[name] = value) };
  }

  it('creates a context around next, honouring the configured header name', async () => {
    const response = respond();
    let seen: string | undefined;

    await new Promise<void>((resolve) =>
      middleware.use({ headers: { 'x-correlation-id': 'from-client' } }, response, () => {
        seen = context.requestId;
        resolve();
      }),
    );

    expect(seen).toBe('from-client');
    expect(response.headers['x-correlation-id']).toBe('from-client');
  });

  it('generates an id when the header is missing', async () => {
    const response = respond();

    await new Promise<void>((resolve) => middleware.use({ headers: {} }, response, () => resolve()));

    expect(response.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps an id already set by an outer CLS middleware', async () => {
    const response = respond();

    await context.run(
      () => new Promise<void>((resolve) => middleware.use({ headers: { 'x-correlation-id': 'ignored' } }, response, () => resolve())),
      { requestId: 'outer-id' },
    );

    expect(response.headers['x-correlation-id']).toBe('outer-id');
  });
});

describe('pickRequestId', () => {
  it('accepts safe ids, takes the first of repeated headers, rejects the rest', () => {
    expect(pickRequestId('req_1.2:3-4')).toBe('req_1.2:3-4');
    expect(pickRequestId(['first', 'second'])).toBe('first');
    expect(pickRequestId('x'.repeat(129))).toMatch(/^[0-9a-f-]{36}$/);
    expect(pickRequestId('a b')).toMatch(/^[0-9a-f-]{36}$/);
    expect(pickRequestId('<script>')).toMatch(/^[0-9a-f-]{36}$/);
    expect(pickRequestId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
