import { AuthenticationError, MultipleErrors, NetworkError, ProtocolError, TimeoutError, UserError } from '@platformatic/kafka';
import { describe, expect, it } from 'vitest';
import {
  AlreadyExistsError,
  ConfigurationError,
  ConnectionTimeoutError,
  InternalError,
  InvalidArgumentError,
  NetworkError as DomainNetworkError,
  PermissionDeniedError,
  ServiceUnavailableError,
  UnauthenticatedError,
} from '@archinest/core';
import { toKafkaConfigurationError, toKafkaError } from './error-mapping.js';

describe('toKafkaError', () => {
  it.each([
    ['a client timeout, which the library tags as a network error', new TimeoutError('late'), ConnectionTimeoutError],
    ['one broker lost', new NetworkError('lost'), DomainNetworkError],
    ['every broker lost', new MultipleErrors('down', [new NetworkError('a'), new NetworkError('b')]), ServiceUnavailableError],
    ['a coordinator that is not available', new ProtocolError('COORDINATOR_NOT_AVAILABLE'), ServiceUnavailableError],
    ['a coordinator that is loading', new ProtocolError('COORDINATOR_LOAD_IN_PROGRESS'), ServiceUnavailableError],
    ['a moved coordinator', new ProtocolError('NOT_COORDINATOR'), ServiceUnavailableError],
    ['a nested protocol code', new MultipleErrors('failed', [new ProtocolError('TOPIC_ALREADY_EXISTS')]), AlreadyExistsError],
    ['an authorization failure', new ProtocolError('GROUP_AUTHORIZATION_FAILED'), PermissionDeniedError],
    ['failed authentication', new AuthenticationError('denied'), UnauthenticatedError],
    ['a rejected argument', new UserError('bad'), InvalidArgumentError],
    ['an unknown failure', new Error('boom'), InternalError],
  ])('maps %s', (_name, error, expected) => {
    const mapped = toKafkaError(error, 'produce');
    expect(mapped).toBeInstanceOf(expected);
    expect(mapped.cause).toBe(error);
  });

  it('keeps a domain error as it is', () => {
    const error = new InvalidArgumentError();
    expect(toKafkaError(error, 'produce')).toBe(error);
  });

  it('reports a rejected client option as a configuration error', () => {
    expect(toKafkaConfigurationError(new UserError('bad option'), 'init')).toBeInstanceOf(ConfigurationError);
  });
});
