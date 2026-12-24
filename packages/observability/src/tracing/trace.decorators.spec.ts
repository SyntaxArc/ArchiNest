import 'reflect-metadata';
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { Get } from '@nestjs/common';
import { BaseError, InternalError, InvalidArgumentError, NotFoundError } from '@archinest/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTelemetry } from '../testing/index.js';
import { parameterNames } from './method-wrapper.js';
import { TraceSpan, TraceClass, TraceRoot, traceSpan } from './trace.decorators.js';

let telemetry: InMemoryTelemetry;

beforeEach(() => {
  telemetry = new InMemoryTelemetry();
  telemetry.start();
});

afterEach(async () => {
  await telemetry.stop();
});

class OrderLogic {
  @TraceSpan()
  async load(orderId: number): Promise<{ id: number }> {
    await Promise.resolve();
    return { id: orderId };
  }

  @TraceSpan({ name: 'orders.price', kind: SpanKind.CLIENT, attributes: { layer: 'logic' } })
  price(): number {
    return 42;
  }

  @TraceSpan({ attributes: { layer: 'logic', apiKey: 'sk-123', 'user.password': 'pw' } })
  staticSecrets(): void {}

  @TraceSpan({ captureArgs: ['orderId', 'password', 2, 9] })
  capture(orderId: number, password: string, payload: { a: number }): number {
    return orderId + password.length + payload.a;
  }

  @TraceSpan()
  fail(error: Error): never {
    throw error;
  }

  @TraceSpan()
  async failAsync(error: Error): Promise<never> {
    await Promise.resolve();
    throw error;
  }

  @TraceSpan()
  async outer(): Promise<void> {
    await this.inner();
  }

  @TraceSpan()
  async inner(): Promise<void> {
    await Promise.resolve();
  }

  @TraceRoot()
  async detached(): Promise<void> {
    await this.inner();
  }

  @TraceSpan()
  @Get('/handler')
  route(): string {
    return 'ok';
  }
}

describe('@TraceSpan()', () => {
  it('wraps async methods in a span named Class.method and preserves the result', async () => {
    await expect(new OrderLogic().load(7)).resolves.toEqual({ id: 7 });

    const span = telemetry.spanNamed('OrderLogic.load');
    expect(span?.attributes['code.function.name']).toBe('OrderLogic.load');
    expect(span?.kind).toBe(SpanKind.INTERNAL);
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    expect(span?.ended).toBe(true);
  });

  it('supports sync methods, custom name, kind and attributes', () => {
    expect(new OrderLogic().price()).toBe(42);

    const span = telemetry.spanNamed('orders.price');
    expect(span?.kind).toBe(SpanKind.CLIENT);
    expect(span?.attributes['layer']).toBe('logic');
  });

  it('captures selected arguments by name or index and redacts sensitive ones', () => {
    new OrderLogic().capture(5, 'hunter2', { a: 1 });

    const attributes = telemetry.spanNamed('OrderLogic.capture')?.attributes;
    expect(attributes?.['code.function.arg.orderId']).toBe(5);
    expect(attributes?.['code.function.arg.password']).toBe('***');
    expect(attributes?.['code.function.arg.payload']).toBe('{"a":1}');
    expect(Object.keys(attributes ?? {}).some((key) => key.endsWith('.9'))).toBe(false);
  });

  it('redacts sensitive static attributes', () => {
    new OrderLogic().staticSecrets();

    const attributes = telemetry.spanNamed('OrderLogic.staticSecrets')?.attributes;
    expect(attributes?.['layer']).toBe('logic');
    expect(attributes?.['apiKey']).toBe('***');
    expect(attributes?.['user.password']).toBe('***');
  });

  it('records a sync exception, marks the span as failed and rethrows', () => {
    const failure = new Error('kaput');

    expect(() => new OrderLogic().fail(failure)).toThrow(failure);

    const span = telemetry.spanNamed('OrderLogic.fail');
    expect(span?.status).toEqual({ code: SpanStatusCode.ERROR, message: 'kaput' });
    expect(span?.attributes['error.type']).toBe('Error');
    expect(span?.events[0]?.name).toBe('exception');
    expect(span?.ended).toBe(true);
  });

  it('records an async rejection', async () => {
    await expect(new OrderLogic().failAsync(new TypeError('nope'))).rejects.toThrow('nope');

    const span = telemetry.spanNamed('OrderLogic.failAsync');
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes['error.type']).toBe('TypeError');
  });

  it('leaves the status unset for handled client errors but still records them', () => {
    const logic = new OrderLogic();

    expect(() => logic.fail(new NotFoundError())).toThrow(BaseError);
    expect(() => logic.fail(new InvalidArgumentError())).toThrow(BaseError);

    const [first, second] = telemetry.spans;
    expect(first?.status.code).toBe(SpanStatusCode.UNSET);
    expect(first?.attributes['error.type']).toBe('NOT_FOUND');
    expect(first?.events).toHaveLength(1);
    expect(second?.attributes['error.type']).toBe('INVALID_ARGUMENT');
  });

  it('marks server-side domain errors as failed with their code', () => {
    expect(() => new OrderLogic().fail(new InternalError())).toThrow(BaseError);

    const span = telemetry.spanNamed('OrderLogic.fail');
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes['error.type']).toBe('INTERNAL_ERROR');
  });

  it('nests spans through the active context', async () => {
    await new OrderLogic().outer();

    const outer = telemetry.spanNamed('OrderLogic.outer');
    const inner = telemetry.spanNamed('OrderLogic.inner');
    expect(inner?.parentSpanContext?.spanId).toBe(outer?.spanContext().spanId);
    expect(inner?.spanContext().traceId).toBe(outer?.spanContext().traceId);
  });

  it('@TraceRoot starts a new trace and links to the caller', async () => {
    await trace.getTracer('t').startActiveSpan('caller', async (caller) => {
      await new OrderLogic().detached();
      caller.end();
    });

    const root = telemetry.spanNamed('OrderLogic.detached');
    const caller = telemetry.spanNamed('caller');
    expect(root?.parentSpanContext).toBeUndefined();
    expect(root?.spanContext().traceId).not.toBe(caller?.spanContext().traceId);
    expect(root?.links[0]?.context.spanId).toBe(caller?.spanContext().spanId);
    const inner = telemetry.spanNamed('OrderLogic.inner');
    expect(inner?.spanContext().traceId).toBe(root?.spanContext().traceId);
  });

  it('keeps other decorators metadata such as Nest route definitions', () => {
    const handler = Object.getOwnPropertyDescriptor(OrderLogic.prototype, 'route')?.value as () => string;

    expect(Reflect.getMetadata('path', handler)).toBe('/handler');
    expect(handler.name).toBe('route');
    expect(new OrderLogic().route()).toBe('ok');
  });

  it('is a no-op without an SDK', async () => {
    await telemetry.stop();

    await expect(new OrderLogic().load(1)).resolves.toEqual({ id: 1 });
    expect(telemetry.spans).toEqual([]);
    telemetry.start();
  });

  it('rejects non-method targets', () => {
    expect(() => {
      TraceSpan()({}, 'x', { value: 5 } as PropertyDescriptor);
    }).toThrow(TypeError);
  });
});

describe('@TraceClass()', () => {
  @TraceClass({ attributes: { component: 'mailer' } })
  class Mailer {
    send(): string {
      return 'sent';
    }

    async queue(): Promise<number> {
      return 1;
    }

    _internal(): string {
      return 'private';
    }

    get size(): number {
      return 3;
    }
  }

  it('traces every public method and leaves private, accessor and constructor alone', async () => {
    const mailer = new Mailer();

    expect(mailer.send()).toBe('sent');
    await mailer.queue();
    expect(mailer._internal()).toBe('private');
    expect(mailer.size).toBe(3);

    expect(telemetry.spans.map((span) => span.name).sort()).toEqual(['Mailer.queue', 'Mailer.send']);
    expect(telemetry.spanNamed('Mailer.send')?.attributes['component']).toBe('mailer');
  });
});

describe('parameterNames', () => {
  it('reads simple, default, rest and destructured parameters', () => {
    function sample(a: number, b = (1 + 2), ...rest: number[]): number {
      return a + b + rest.length;
    }
    const arrow = ({ x }: { x: number }, [y]: number[], z: string): string => `${x}${y}${z}`;

    expect(parameterNames(sample)).toEqual(['a', 'b', 'rest']);
    expect(parameterNames(arrow)).toEqual(['', '', 'z']);
    expect(parameterNames((() => 1) as never)).toEqual([]);
  });
});

describe('traceSpan()', () => {
  it('wraps a plain function in a span named after it and keeps this and the result', async () => {
    async function loadUser(this: { prefix: string }, id: number): Promise<string> {
      return `${this.prefix}${id}`;
    }
    const traced = traceSpan(loadUser, { captureArgs: ['id'] });

    await expect(traced.call({ prefix: 'u' }, 7)).resolves.toBe('u7');
    expect(telemetry.spanNamed('loadUser')?.attributes).toMatchObject({ 'code.function.name': 'loadUser', 'code.function.arg.id': 7 });
  });

  it('records a placeholder for an argument that cannot be read', () => {
    const traced = traceSpan(function read(_value: object): void {}, { captureArgs: [0] });
    traced({
      toJSON: () => {
        throw new Error('no');
      },
    });

    expect(telemetry.spanNamed('read')?.attributes['code.function.arg._value']).toBe('<unreadable>');
  });
});

describe('@TraceClass() members', () => {
  @TraceClass({ exclude: ['skipped'] })
  class Factory {
    static create(): string {
      return new Factory().skipped();
    }

    static _hidden(): number {
      return 1;
    }

    static Nested = class Nested {};

    skipped(): string {
      return 'x';
    }
  }

  it('traces static methods and leaves excluded members alone', () => {
    expect(Factory.create()).toBe('x');
    Factory._hidden();

    expect(telemetry.spans.map((span) => span.name)).toEqual(['Factory.create']);
    expect(new Factory.Nested()).toBeInstanceOf(Factory.Nested);
  });
});
