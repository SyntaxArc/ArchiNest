import type { ArgumentsHost } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AlreadyExistsError, InternalError, NotFoundError } from '../models/errors/index.js';
import { DomainExceptionFilter } from './domain-exception.filter.js';
import { toErrorBody } from './error-body.js';

interface Reply {
  response: unknown;
  body: unknown;
  status: number;
}

function harness(): { filter: DomainExceptionFilter; replies: Reply[]; response: object } {
  const replies: Reply[] = [];
  const response = {};
  const adapterHost = {
    httpAdapter: {
      reply: (res: unknown, body: unknown, status: number): void => {
        replies.push({ response: res, body, status });
      },
    },
  } as unknown as HttpAdapterHost;
  const filter = new DomainExceptionFilter(adapterHost);
  return { filter, replies, response };
}

function hostFor(response: object): ArgumentsHost {
  return { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost;
}

describe('DomainExceptionFilter', () => {
  it('replies with the stable body and the error status', () => {
    const { filter, replies, response } = harness();

    filter.catch(new AlreadyExistsError({ email: 'a@b.c' }, { code: 'USER_ALREADY_EXISTS' }), hostFor(response));

    expect(replies).toEqual([
      {
        response,
        status: 409,
        body: {
          statusCode: 409,
          code: 'USER_ALREADY_EXISTS',
          message: 'Resource already exists',
          details: { email: 'a@b.c' },
        },
      },
    ]);
  });

  it('omits details when the error carries none', () => {
    const { filter, replies, response } = harness();

    filter.catch(new NotFoundError(), hostFor(response));

    expect(replies[0]?.body).toEqual({ statusCode: 404, code: 'NOT_FOUND', message: 'Requested resource not found' });
  });

  it('never leaks the message, details or cause of a server error', () => {
    const body = toErrorBody(
      new InternalError({ sql: 'select 1' }, { message: 'connection refused to 10.0.0.5', cause: new Error('x') }),
    );

    expect(body).toEqual({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Internal server error' });
  });
});
