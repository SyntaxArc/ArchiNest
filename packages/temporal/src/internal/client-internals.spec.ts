import { WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError } from '@temporalio/common';
import { describe, expect, it } from 'vitest';
import { AlreadyExistsError, InvalidArgumentError, NotFoundError, TemporalConfigSection } from '@archinest/core';
import { channelArgs, connectionOptions, tlsOption } from './connection-options.js';
import { mapTemporalError } from './error-mapping.js';
import { uuid7 } from './uuid.js';

describe('mapTemporalError', () => {
  it('maps the SDK errors to core errors and keeps the cause', () => {
    const started = new WorkflowExecutionAlreadyStartedError('started', 'order-1', 'OrderWorkflow');
    const missing = new WorkflowNotFoundError('missing', 'order-2', undefined);

    expect(mapTemporalError(started, 'start', 'order-1')).toBeInstanceOf(AlreadyExistsError);
    expect(mapTemporalError(missing, 'describe', 'order-2')).toBeInstanceOf(NotFoundError);
    expect(mapTemporalError(missing, 'describe', 'order-2')).toHaveProperty('cause', missing);
  });

  it('leaves errors that are not from Temporal as they are', () => {
    const failure = new TypeError('broken');

    expect(mapTemporalError(failure, 'start', undefined)).toBe(failure);
  });
});

describe('connection options', () => {
  it('passes the address, the API key and the connect timeout on', () => {
    const config = new TemporalConfigSection();
    config.API_KEY = 'key';
    config.CONNECT_TIMEOUT = 5;

    expect(connectionOptions(config)).toMatchObject({ address: 'localhost:7233', apiKey: 'key', connectTimeout: 5000 });
  });

  it('sets the compression only when it is configured', () => {
    const config = new TemporalConfigSection();
    expect(channelArgs(config)).not.toHaveProperty(['grpc.default_compression_algorithm']);

    config.GRPC_COMPRESSION = 'gzip';
    expect(channelArgs(config)).toHaveProperty(['grpc.default_compression_algorithm'], 2);
  });

  it('leaves TLS to the SDK unless it is switched or customised', () => {
    const config = new TemporalConfigSection();
    expect(tlsOption(config)).toBeUndefined();

    config.TLS.IS_ENABLED = false;
    expect(tlsOption(config)).toBe(false);

    config.TLS.IS_ENABLED = true;
    config.TLS.SERVER_NAME = 'temporal.internal';
    expect(tlsOption(config)).toEqual({ serverNameOverride: 'temporal.internal' });
  });

  it('reports an unreadable certificate as an invalid argument', () => {
    const config = new TemporalConfigSection();
    config.TLS.CA_CERT = '/nonexistent/ca.pem';

    expect(() => tlsOption(config)).toThrow(InvalidArgumentError);
  });
});

describe('uuid7', () => {
  it('starts with the time and carries the version and variant', () => {
    expect(uuid7(0x0190_0000_0001)).toMatch(/^01900000-0001-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
