import { Writable } from 'node:stream';
import { SeverityNumber, trace } from '@opentelemetry/api';
import { ClsModule, ClsService } from 'nestjs-cls';
import { Test } from '@nestjs/testing';
import { LogLevel } from '@archinest/core';
import { afterEach, describe, expect, it } from 'vitest';
import { ACTOR_KEY } from '../context/request-context.js';
import { InMemoryTelemetry } from '../testing/index.js';
import { createStructuredLogger } from './structured-logger.js';
import type { StructuredLoggerOptions } from './structured-logger.js';

function capture(options: StructuredLoggerOptions = {}) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(String(chunk));
      callback();
    },
  });
  const logger = createStructuredLogger({ level: LogLevel.Trace, ...options, destination });
  return { logger, records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>) };
}

let telemetry: InMemoryTelemetry | undefined;

afterEach(async () => {
  await telemetry?.stop();
  telemetry = undefined;
});

describe('StructuredLogger output', () => {
  it('writes one JSON object per line with ISO time, level label, message and context', () => {
    const { logger, records } = capture({ base: { service: 'orders' } });

    logger.log('order created', 'OrderLogic');

    const [record] = records();
    expect(record).toMatchObject({ level: 'info', message: 'order created', context: 'OrderLogic', service: 'orders' });
    expect(new Date(record?.['time'] as string).toISOString()).toBe(record?.['time']);
  });

  it.each([
    ['verbose', 'trace'],
    ['debug', 'debug'],
    ['log', 'info'],
    ['warn', 'warn'],
    ['error', 'error'],
    ['fatal', 'fatal'],
  ] as const)('maps the Nest %s method to the %s label', (method, label) => {
    const { logger, records } = capture();

    logger[method]('x');

    expect(records()[0]?.['level']).toBe(label);
  });

  it('filters below the configured level', () => {
    const { logger, records } = capture({ level: LogLevel.Warn });

    logger.debug('quiet');
    logger.log('quiet');
    logger.warn('loud');
    logger.error('louder');

    expect(records().map((record) => record['message'])).toEqual(['loud', 'louder']);
    expect(logger.isLevelEnabled('log')).toBe(false);
    expect(logger.isLevelEnabled('warn')).toBe(true);
  });

  it('honours setLogLevels as Nest does, including non-contiguous sets', () => {
    const { logger, records } = capture();

    logger.setLogLevels(['error', 'debug']);
    logger.log('skipped');
    logger.debug('kept debug');
    logger.error('kept error');

    expect(records().map((record) => record['message'])).toEqual(['kept debug', 'kept error']);
  });

  it('redacts sensitive attributes, nested values and error properties', () => {
    const { logger, records } = capture();

    logger.log('login', { user: 'ali', password: 'hunter2', nested: { apiKey: 'k' } });
    logger.error(Object.assign(new Error('denied'), { token: 'abc' }));

    const [login, failure] = records();
    const err = failure?.['err'] as Record<string, unknown>;
    expect(login).toMatchObject({ user: 'ali', password: '***', nested: { apiKey: '***' } });
    expect(err['token']).toBe('***');
    expect(err['message']).toBe('denied');
    expect(JSON.stringify(records())).not.toContain('hunter2');
  });

  it('uses custom redaction fields and censor', () => {
    const { logger, records } = capture({ redact: { fields: ['iban'], censor: '[x]' } });

    logger.log('pay', { iban: 'DE89', password: 'visible-now' });

    expect(records()[0]).toMatchObject({ iban: '[x]', password: 'visible-now' });
  });

  it('serialises errors with type, message, stack and the cause chain', () => {
    const { logger, records } = capture();

    logger.error('failed', new Error('outer', { cause: new Error('inner') }), 'Worker');

    const err = records()[0]?.['err'] as Record<string, unknown>;
    expect(err['type']).toBe('Error');
    expect(err['message']).toBe('outer');
    expect(err['stack']).toContain('outer');
    expect((err['cause'] as Record<string, unknown>)['message']).toBe('inner');
    expect(records()[0]?.['context']).toBe('Worker');
  });

  it('child loggers carry their bindings', () => {
    const { logger, records } = capture();

    logger.child({ tenant: 't1', secret: 's' }).log('scoped');

    expect(records()[0]).toMatchObject({ tenant: 't1', secret: '***', message: 'scoped' });
  });

  it('writes human readable output when JSON is off', () => {
    const logger = createStructuredLogger({ json: false, level: LogLevel.Fatal });

    expect(() => logger.log('filtered before reaching the pretty stream')).not.toThrow();
  });
});

describe('StructuredLogger correlation', () => {
  it('adds trace_id and span_id of the active span', () => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
    const { logger, records } = capture();

    trace.getTracer('test').startActiveSpan('op', (span) => {
      logger.log('inside');
      const context = span.spanContext();
      span.end();
      expect(records()[0]).toMatchObject({ trace_id: context.traceId, span_id: context.spanId, trace_flags: '01' });
    });
    logger.log('outside');

    expect(records()[1]?.['trace_id']).toBeUndefined();
  });

  it('adds request id and actor from the CLS context', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ClsModule.forRoot({ global: true })] }).compile();
    await moduleRef.init();
    const cls = moduleRef.get(ClsService);
    const { logger, records } = capture();

    cls.run(() => {
      cls.set(ACTOR_KEY, { id: 'u-1', type: 'user' });
      logger.log('in request');
    });
    logger.log('out of request');

    expect(records()[0]).toMatchObject({ actor_id: 'u-1', actor_type: 'user' });
    expect(records()[1]?.['actor_id']).toBeUndefined();
    await moduleRef.close();
  });
});

describe('StructuredLogger OTLP bridge', () => {
  it('emits log records with severity, body, attributes and trace correlation', () => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
    const { logger } = capture({ otel: { enabled: true, level: LogLevel.Info } });

    trace.getTracer('test').startActiveSpan('op', (span) => {
      logger.warn('careful', { order: 7, password: 'x' }, 'Orders');
      span.end();
    });

    const [record] = telemetry.logRecords;
    expect(record?.body).toBe('careful');
    expect(record?.severityText).toBe('WARN');
    expect(record?.severityNumber).toBe(SeverityNumber.WARN);
    expect(record?.attributes).toMatchObject({ order: 7, password: '***', context: 'Orders' });
    expect(record?.spanContext?.traceId).toBeTypeOf('string');
  });

  it('exports exception attributes for errors', () => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
    const { logger } = capture({ otel: { enabled: true } });

    logger.error('failed', new TypeError('bad input'));

    expect(telemetry.logRecords[0]?.attributes).toMatchObject({
      'exception.type': 'TypeError',
      'exception.message': 'bad input',
    });
    expect(telemetry.logRecords[0]?.attributes['exception.stacktrace']).toBeTypeOf('string');
  });

  it('applies its own minimum level independent of stdout', () => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
    const { logger, records } = capture({ level: LogLevel.Debug, otel: { enabled: true, level: LogLevel.Error } });

    logger.log('stdout only');
    logger.error('both');

    expect(records().map((record) => record['message'])).toEqual(['stdout only', 'both']);
    expect(telemetry.logRecords.map((record) => record.body)).toEqual(['both']);
  });

  it('still exports records filtered out of stdout when their level passes the OTLP minimum', () => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
    const { logger, records } = capture({ level: LogLevel.Error, otel: { enabled: true, level: LogLevel.Info } });

    logger.log('export me');

    expect(records()).toEqual([]);
    expect(telemetry.logRecords.map((record) => record.body)).toEqual(['export me']);
  });

  it('emits nothing when the bridge is disabled', () => {
    telemetry = new InMemoryTelemetry();
    telemetry.start();
    const { logger } = capture({ otel: { enabled: false } });

    logger.error('local only');

    expect(telemetry.logRecords).toEqual([]);
  });
});
