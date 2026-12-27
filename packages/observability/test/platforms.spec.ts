import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { startApp } from './support/app-process.js';
import {
  OtlpReceiver,
  logRecordsOf,
  metricPoints,
  resourceAttributes,
  spanAttribute,
  spansOf,
} from './support/receiver.js';
import type { AttributeValue, LogRecord, MetricPoint, OtlpSpan, ReceivedRequest } from './support/receiver.js';

const registerEntry = fileURLToPath(new URL('../dist/register.js', import.meta.url));
const nestApp = fileURLToPath(new URL('./fixtures/platform-app.mjs', import.meta.url));
const plainApp = fileURLToPath(new URL('./fixtures/plain-app.mjs', import.meta.url));
const suite = existsSync(registerEntry) ? describe : describe.skip;

const INCOMING_TRACE = '0af7651916cd43dd8448eb211c80319c';
const INCOMING_SPAN = 'b7ad6b7169203331';
const TRACEPARENT = `00-${INCOMING_TRACE}-${INCOMING_SPAN}-01`;
const SERVER = 2;
const CLIENT = 3;
const UNSET = 0;
const FAILED = 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PLATFORMS = ['express', 'fastify'];
const START_TIMEOUT_MS = 120_000;

type Call = [name: string, path: string, init?: RequestInit];

interface Reply {
  status: number;
  requestId: string | null;
  body: string;
}

interface Run {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  resource: Record<string, AttributeValue>;
  spans: OtlpSpan[];
  logs: LogRecord[];
  peer: ReceivedRequest[];
  reply(name: string): Reply;
  metric(name: string): MetricPoint[];
}

const NEST_CALLS: Call[] = [
  ['show', '/orders/5?expand=1', { headers: { traceparent: TRACEPARENT, 'x-request-id': 'req-abc' } }],
  ['create', '/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku: 'a1' }) }],
  ['missing', '/orders/missing'],
  ['bad', '/orders/bad'],
  ['boom', '/orders/boom'],
  ['events', '/orders/events'],
  ['streamFail', '/orders/stream-fail'],
  ['outbound', '/orders/outbound'],
  ['live', '/health/live'],
];

async function run(script: string, env: Record<string, string>, calls: Call[]): Promise<Run> {
  const receiver = new OtlpReceiver();
  await receiver.start();
  try {
    const app = await startApp(script, {
      OTEL__IS_ENABLED: 'true',
      OTEL__SERVICE_NAME: 'platform-test',
      OTEL__PROTOCOL: 'http/json',
      OTEL__OTLP_ENDPOINT: receiver.origin,
      OTEL__TRACES_SAMPLER: 'always_on',
      OTEL__LOGS_EXPORTER: 'otlp',
      OTEL__METRIC_EXPORT_INTERVAL_MS: '60000',
      LOGGING__JSON: 'true',
      APP_PEER: receiver.origin,
      ...env,
    });
    const replies = new Map<string, Reply>();
    for (const [name, path, init] of calls) {
      const response = await fetch(`${app.base}${path}`, init);
      replies.set(name, { status: response.status, requestId: response.headers.get('x-request-id'), body: await response.text() });
    }
    const exitCode = await app.close();
    const traces = receiver.json('/v1/traces');
    const metrics = receiver.json('/v1/metrics');
    return {
      exitCode,
      ...app.output(),
      resource: traces.length === 0 ? {} : resourceAttributes(traces[0]),
      spans: spansOf(traces),
      logs: logRecordsOf(receiver.json('/v1/logs')),
      peer: receiver.to('/peer'),
      reply: (name) => {
        const reply = replies.get(name);
        if (reply === undefined) throw new Error(`no request named ${name} was made`);
        return reply;
      },
      metric: (name) => metricPoints(metrics, name),
    };
  } finally {
    await receiver.stop();
  }
}

function only(result: Run, name: string): OtlpSpan {
  const found = result.spans.filter((span) => span.name === name);
  if (found.length !== 1) throw new Error(`expected one span named ${name}, found ${found.length}`);
  return found[0] as OtlpSpan;
}

function serverSpan(result: Run, path: string): OtlpSpan {
  const found = result.spans.find((span) => span.kind === SERVER && spanAttribute(span, 'url.path') === path);
  if (found === undefined) throw new Error(`no server span for ${path}`);
  return found;
}

function point(points: MetricPoint[], attributes: Record<string, AttributeValue>): MetricPoint {
  const found = points.find((item) => Object.entries(attributes).every(([key, value]) => item.attributes[key] === value));
  if (found === undefined) throw new Error(`no data point with ${JSON.stringify(attributes)} in ${JSON.stringify(points)}`);
  return found;
}

function jsonLines(text: string): Array<Record<string, unknown>> {
  return text
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function statusOf(span: OtlpSpan): number {
  return span.status?.code ?? UNSET;
}

suite.each(PLATFORMS)('a Nest application on %s', (platform) => {
  let result: Run;

  beforeAll(async () => {
    result = await run(nestApp, { APP_PLATFORM: platform }, NEST_CALLS);
  }, START_TIMEOUT_MS);

  it('stops cleanly and exports its telemetry when the application closes', () => {
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('CLOSED');
    expect(result.resource).toMatchObject({
      'service.name': 'platform-test',
      'telemetry.sdk.language': 'nodejs',
      'telemetry.sdk.name': 'opentelemetry',
    });
  });

  it('names the server span after the route and continues the trace of the caller', () => {
    const server = serverSpan(result, '/orders/5');
    const handler = only(result, 'OrdersController.show');
    const load = only(result, 'OrdersService.load');

    expect(server.name).toBe('GET /orders/:id');
    expect(server.traceId).toBe(INCOMING_TRACE);
    expect(server.parentSpanId).toBe(INCOMING_SPAN);
    expect(spanAttribute(server, 'http.route')).toBe('/orders/:id');
    expect(spanAttribute(server, 'request.id')).toBe('req-abc');
    expect(handler.parentSpanId).toBe(server.spanId);
    expect(load.parentSpanId).toBe(handler.spanId);
    expect(spanAttribute(load, 'code.function.arg.id')).toBe('5');
  });

  it('returns the request id of the caller and makes one when there is none', () => {
    const show = result.reply('show');
    const create = result.reply('create');

    expect(show).toMatchObject({ status: 200, requestId: 'req-abc' });
    expect(JSON.parse(show.body)).toEqual({ id: '5', requestId: 'req-abc' });
    expect(create.status).toBe(201);
    expect(create.requestId).toMatch(UUID);
    expect(JSON.parse(create.body)).toEqual({ received: { sku: 'a1' }, requestId: create.requestId });
  });

  it('sends the trace on to the service it calls', () => {
    const server = serverSpan(result, '/orders/outbound');
    const client = result.spans.find((span) => span.kind === CLIENT && span.traceId === server.traceId);

    expect(result.reply('outbound').status).toBe(200);
    expect(client?.parentSpanId).toBe(only(result, 'OrdersController.outbound').spanId);
    expect(result.peer[0]?.headers['traceparent']).toBe(`00-${server.traceId}-${client?.spanId}-01`);
  });

  it('records failures on the spans and leaves client errors unmarked', () => {
    const boom = only(result, 'OrdersController.boom');
    const bad = only(result, 'OrdersController.bad');

    expect(boom.status).toMatchObject({ code: FAILED, message: 'boom happened' });
    expect(boom.events?.map((event) => event.name)).toContain('exception');
    expect(spanAttribute(boom, 'error.type')).toBe('Error');
    expect(statusOf(bad)).toBe(UNSET);
    expect(spanAttribute(bad, 'error.type')).toBe('BadRequestException');
    expect(statusOf(serverSpan(result, '/orders/boom'))).toBe(FAILED);
    expect(statusOf(serverSpan(result, '/orders/bad'))).toBe(UNSET);
  });

  it('adds the route to the HTTP server metrics', () => {
    const upstream = result.metric('http.server.request.duration');
    const own = result.metric('app.http.server.request.duration');

    expect(point(upstream, { 'http.route': '/orders/:id' }).attributes['http.response.status_code']).toBe(200);
    expect(point(own, { 'http.route': '/orders/:id' }).attributes).toMatchObject({
      'http.request.method': 'GET',
      'http.response.status_code': 200,
    });
    expect(point(own, { 'http.route': '/orders', 'http.request.method': 'POST' }).attributes['http.response.status_code']).toBe(201);
    expect(result.metric('app.http.server.active_requests').map((item) => item.value)).toEqual([0, 0]);
  });

  it('reports the status the client received and an error type only for failures', () => {
    const own = result.metric('app.http.server.request.duration');
    const bad = point(own, { 'http.route': '/orders/bad' }).attributes;

    expect(result.reply('bad').status).toBe(400);
    expect(bad['http.response.status_code']).toBe(400);
    expect(bad).not.toHaveProperty('error.type');
    expect(result.reply('boom').status).toBe(500);
    expect(point(own, { 'http.route': '/orders/boom' }).attributes).toMatchObject({
      'http.response.status_code': 500,
      'error.type': 'Error',
    });
    expect(result.reply('missing').status).toBe(500);
    expect(point(own, { 'http.route': '/orders/missing' }).attributes).toMatchObject({
      'http.response.status_code': 500,
      'error.type': 'NOT_FOUND',
    });
  });

  it('counts and times the decorated method', () => {
    expect(point(result.metric('ordersservice.load.calls'), { status: 'ok' }).value).toBe(1);
    expect(point(result.metric('ordersservice.load.duration'), { status: 'ok' }).count).toBe(1);
  });

  it('ties the logs to the trace and the request', () => {
    const exported = result.logs.find((record) => record.body === 'loading order 5');
    const printed = jsonLines(result.stdout).find((line) => line['message'] === 'loading order 5');

    expect(exported).toMatchObject({ severityText: 'INFO', traceId: INCOMING_TRACE });
    expect(exported?.attributes).toMatchObject({ request_id: 'req-abc', context: 'OrdersService' });
    expect(printed).toMatchObject({
      level: 'info',
      service: 'platform-test',
      trace_id: INCOMING_TRACE,
      request_id: 'req-abc',
    });
  });

  it('exports an unhandled error as a log record with the exception', () => {
    const failure = result.logs.find((record) => record.body === 'boom happened');

    expect(failure?.severityText).toBe('ERROR');
    expect(failure?.traceId).toBe(serverSpan(result, '/orders/boom').traceId);
    expect(failure?.attributes).toMatchObject({ 'exception.type': 'Error', 'exception.message': 'boom happened' });
    expect(String(failure?.attributes['exception.stacktrace'])).toContain('OrdersController.boom');
  });

  it('writes information to standard output and warnings and errors to standard error', () => {
    const output = jsonLines(result.stdout).map((line) => String(line['level']));
    const errors = jsonLines(result.stderr).map((line) => String(line['level']));

    expect(output).toContain('info');
    expect(output.filter((level) => ['warn', 'error', 'fatal'].includes(level))).toEqual([]);
    expect(errors).toContain('error');
    expect(errors.filter((level) => !['warn', 'error', 'fatal'].includes(level))).toEqual([]);
  });

  it('streams server-sent events and ends a failing stream with an error event', () => {
    expect(result.reply('events').body.match(/^data: /gm)).toHaveLength(3);
    expect(result.reply('streamFail').body).toContain('event: error');
    expect(statusOf(only(result, 'OrdersController.events'))).toBe(UNSET);
    expect(point(result.metric('app.http.server.request.duration'), { 'http.route': '/orders/stream-fail' }).attributes).toMatchObject({
      'http.response.status_code': 200,
      'error.type': 'NOT_FOUND',
    });
  });

  it('leaves the health routes out of the traces and the request metrics', () => {
    const routes = result.metric('app.http.server.request.duration').map((item) => String(item.attributes['http.route']));

    expect(result.reply('live').status).toBe(200);
    expect(result.spans.filter((span) => String(spanAttribute(span, 'url.path')).startsWith('/health'))).toEqual([]);
    expect(routes.filter((route) => route.startsWith('/health'))).toEqual([]);
  });
});

suite.each(PLATFORMS)('a Nest application on %s with the ArchiNest exception filter', (platform) => {
  let result: Run;

  beforeAll(async () => {
    result = await run(nestApp, { APP_PLATFORM: platform, APP_FILTERS: '1' }, [
      ['missing', '/orders/missing'],
      ['streamFail', '/orders/stream-fail'],
    ]);
  }, START_TIMEOUT_MS);

  it('answers a domain error with its own status and reports that status', () => {
    const missing = result.reply('missing');
    const measured = point(result.metric('app.http.server.request.duration'), { 'http.route': '/orders/missing' }).attributes;

    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body)).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expect(measured['http.response.status_code']).toBe(404);
    expect(measured).not.toHaveProperty('error.type');
    expect(statusOf(serverSpan(result, '/orders/missing'))).toBe(UNSET);
  });

  it('ends a failing event stream with the body of the error', () => {
    const stream = result.reply('streamFail').body;

    expect(stream).toContain('event: error');
    expect(stream).toContain('"code":"NOT_FOUND"');
  });

  it('exports the captured error with its exception fields in the trace of the request', () => {
    const trace = serverSpan(result, '/orders/missing').traceId;
    const captured = result.logs.find((record) => record.traceId === trace && record.severityText === 'ERROR');

    expect(captured?.attributes).toMatchObject({ 'exception.type': 'NotFoundError' });
    expect(String(captured?.attributes['exception.stacktrace'])).toContain('OrdersController.missing');
  });
});

suite.each(PLATFORMS)('a Nest application on %s that starts the SDK from the module', (platform) => {
  let result: Run;

  beforeAll(async () => {
    result = await run(nestApp, { APP_PLATFORM: platform, APP_REGISTER: '0' }, [['show', '/orders/5']]);
  }, START_TIMEOUT_MS);

  it('still records the request metrics, the method metrics, the spans and the logs', () => {
    const handler = only(result, 'OrdersController.show');
    const load = only(result, 'OrdersService.load');
    const measured = point(result.metric('app.http.server.request.duration'), { 'http.route': '/orders/:id' });

    expect(result.exitCode).toBe(0);
    expect(result.reply('show').status).toBe(200);
    expect(measured.attributes['http.response.status_code']).toBe(200);
    expect(result.metric('app.http.server.active_requests').map((item) => item.value)).toEqual([0]);
    expect(point(result.metric('ordersservice.load.calls'), { status: 'ok' }).value).toBe(1);
    expect(load.parentSpanId).toBe(handler.spanId);
    expect(result.logs.find((record) => record.body === 'loading order 5')?.traceId).toBe(handler.traceId);
  });
});

suite('a Nest application context without an HTTP server', () => {
  let result: Run;

  beforeAll(async () => {
    result = await run(nestApp, { APP_PLATFORM: 'context' }, []);
  }, START_TIMEOUT_MS);

  it('traces, measures and logs a decorated provider method', () => {
    const load = only(result, 'OrdersService.load');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('RESULT {"id":"7","requestId":null}');
    expect(load.parentSpanId ?? '').toBe('');
    expect(spanAttribute(load, 'code.function.arg.id')).toBe('7');
    expect(point(result.metric('ordersservice.load.calls'), { status: 'ok' }).value).toBe(1);
    expect(point(result.metric('ordersservice.load.duration'), { status: 'ok' }).count).toBe(1);
    expect(result.logs.find((record) => record.body === 'loading order 7')?.traceId).toBe(load.traceId);
    expect(result.resource['service.name']).toBe('platform-test');
  });
});

suite('a plain Node application without Nest', () => {
  let result: Run;

  beforeAll(async () => {
    result = await run(plainApp, {}, [
      ['show', '/orders/5', { headers: { traceparent: TRACEPARENT } }],
      ['outbound', '/outbound'],
      ['boom', '/boom'],
    ]);
  }, START_TIMEOUT_MS);

  it('traces the HTTP server and the wrapped function in the trace of the caller', () => {
    const server = serverSpan(result, '/orders/5');
    const load = only(result, 'loadOrder');

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.reply('show').body)).toEqual({ id: '5' });
    expect(server).toMatchObject({ name: 'GET', traceId: INCOMING_TRACE, parentSpanId: INCOMING_SPAN });
    expect(load.parentSpanId).toBe(server.spanId);
  });

  it('sends the trace on to the service it calls', () => {
    const server = serverSpan(result, '/outbound');
    const client = result.spans.find((span) => span.kind === CLIENT && span.traceId === server.traceId);

    expect(client?.parentSpanId).toBe(server.spanId);
    expect(result.peer[0]?.headers['traceparent']).toBe(`00-${server.traceId}-${client?.spanId}-01`);
  });

  it('counts the wrapped function and reports the failed request', () => {
    const failed = point(result.metric('http.server.request.duration'), { 'http.response.status_code': 500 });

    expect(result.reply('boom').status).toBe(500);
    expect(point(result.metric('plain.load.calls'), { status: 'ok' }).value).toBe(1);
    expect(point(result.metric('plain.load.duration'), { status: 'ok' }).count).toBe(1);
    expect(failed.attributes['error.type']).toBe('500');
    expect(statusOf(serverSpan(result, '/boom'))).toBe(FAILED);
  });

  it('ties the log to the trace', () => {
    const exported = result.logs.find((record) => record.body === 'loading order 5');

    expect(exported).toMatchObject({ severityText: 'INFO', traceId: INCOMING_TRACE });
    expect(jsonLines(result.stdout).find((line) => line['message'] === 'loading order 5')).toMatchObject({
      level: 'info',
      trace_id: INCOMING_TRACE,
    });
  });
});
