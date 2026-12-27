import { Logger } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { SSE_METADATA } from '@nestjs/common/constants.js';
import { concat, firstValueFrom, of, throwError, toArray } from 'rxjs';
import type { Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { NotFoundError } from '../models/errors/index.js';
import { LanguageType } from '../models/types/language.type.js';
import { toErrorBody } from './error-body.js';
import { SseErrorInterceptor } from './sse-error.interceptor.js';

function contextFor(response: object, type = 'http'): ExecutionContext {
  const handler = (): undefined => undefined;
  Reflect.defineMetadata(SSE_METADATA, true, handler);
  return {
    getType: () => type,
    getHandler: () => handler,
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({}) }),
  } as unknown as ExecutionContext;
}

const handlerOf = (stream: Observable<unknown>): CallHandler => ({ handle: () => stream });

const failing = (error: Error): CallHandler => handlerOf(concat(of({ data: 'first' }), throwError(() => error)));

describe('SseErrorInterceptor', () => {
  const interceptor = new SseErrorInterceptor({ language: LanguageType.Fa });
  let logged: MockInstance;

  beforeEach(() => {
    logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([{ headersSent: false }, { raw: { headersSent: false } }, {}])(
    'rethrows the error unchanged before the headers of %j are sent',
    async (response) => {
      const error = new NotFoundError();

      const stream = interceptor.intercept(contextFor(response), failing(error)).pipe(toArray());

      await expect(firstValueFrom(stream)).rejects.toBe(error);
      expect(logged).not.toHaveBeenCalled();
    },
  );

  it.each([{ headersSent: true }, { raw: { headersSent: true } }])(
    'ends a started stream of %j with one localized error event',
    async (response) => {
      const error = new NotFoundError();

      const events = await firstValueFrom(interceptor.intercept(contextFor(response), failing(error)).pipe(toArray()));

      expect(events).toEqual([{ data: 'first' }, { type: 'error', data: toErrorBody(error, LanguageType.Fa) }]);
      expect(logged).toHaveBeenCalledTimes(1);
    },
  );

  it('passes a non-HTTP context through', async () => {
    const error = new NotFoundError();
    const source = throwError(() => error);

    const stream = interceptor.intercept(contextFor({ headersSent: true }, 'rpc'), handlerOf(source));

    expect(stream).toBe(source);
    await expect(firstValueFrom(stream)).rejects.toBe(error);
  });
});
