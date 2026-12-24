import { BaseConfig, LanguageType, NotFoundError } from '@archinest/core';
import { Metadata } from '@grpc/grpc-js';
import { lastValueFrom } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { GrpcExceptionFilter } from './exception.filter.js';
import type { GrpcExceptionFilterOptions } from './exception.filter.js';
import { toGrpcStatusError } from './status-error.js';

class AppConfig extends BaseConfig {}

async function detailsOf(options: GrpcExceptionFilterOptions = {}): Promise<string> {
  const filter = new GrpcExceptionFilter({ capture: false, ...options });
  const host = { switchToRpc: () => ({ getContext: () => new Metadata() }) };
  const failure = await lastValueFrom(filter.catch(new NotFoundError(), host)).catch((error: unknown) => error);
  return (failure as { details: string }).details;
}

describe('gRPC error language', () => {
  afterEach(() => BaseConfig.clearGlobal());

  it('follows the LANGUAGE of the global config', async () => {
    BaseConfig.setGlobal(AppConfig.load({ env: {} }));
    const english = new NotFoundError().message;

    expect(await detailsOf()).not.toBe(english);
    expect(await detailsOf({ language: LanguageType.En })).toBe(english);
    expect(toGrpcStatusError(new NotFoundError()).details).not.toBe(english);
  });

  it('is English without a global config', async () => {
    expect(await detailsOf()).toBe(new NotFoundError().message);
  });
});
