import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { Controller, Logger, Module, Sse } from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { Given, Then, When } from '@cucumber/cucumber';
import { DatabaseError, InvalidArgumentError } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import { Observable } from 'rxjs';
import type { Subscriber } from 'rxjs';
import type { ScenarioContext } from '../scenario_context.js';
import { serve } from '../test_http_apps.js';

interface SseState {
  acknowledged: boolean;
  arrivedEarly: boolean;
  closed: boolean;
}

interface StreamResult {
  status: number;
  headers: IncomingHttpHeaders;
  events: string[];
  errors: string[];
}

interface ReadOptions {
  headers?: OutgoingHttpHeaders;
  stopAfter?: number;
}

const ACKNOWLEDGE_TIMEOUT_MS = 2000;

function stream(state: SseState, produce: (subscriber: Subscriber<MessageEvent>) => Promise<void>): Observable<MessageEvent> {
  return new Observable<MessageEvent>((subscriber) => {
    void produce(subscriber);
    return () => {
      state.closed = true;
    };
  });
}

async function waitForAcknowledgement(state: SseState): Promise<void> {
  const deadline = Date.now() + ACKNOWLEDGE_TIMEOUT_MS;
  while (!state.acknowledged && Date.now() < deadline) await delay(10);
  state.arrivedEarly = state.acknowledged;
}

function countEvents(state: SseState, count: number): Observable<MessageEvent> {
  return stream(state, async (subscriber) => {
    for (let index = 0; index < count && !subscriber.closed; index += 1) {
      subscriber.next({ data: `event-${index}` });
      if (index === 0) await waitForAcknowledgement(state);
      else await delay(10);
    }
    subscriber.complete();
  });
}

function sseModule(state: SseState): new () => unknown {
  @Controller()
  class EventsController {
    @Sse('events')
    events(): Observable<MessageEvent> {
      return countEvents(state, 3);
    }

    @Sse('events-endless')
    endless(): Observable<MessageEvent> {
      return countEvents(state, Number.MAX_SAFE_INTEGER);
    }

    @Sse('events-fail')
    failing(): Observable<MessageEvent> {
      return stream(state, async (subscriber) => {
        subscriber.next({ data: 'event-0' });
        await delay(30);
        subscriber.error(new Error('stream failed'));
      });
    }

    @Sse('events-fail-database')
    failingDatabase(): Observable<MessageEvent> {
      return stream(state, async (subscriber) => {
        subscriber.next({ data: 'event-0' });
        await delay(30);
        subscriber.error(new DatabaseError({ query: 'select secret' }, { message: 'select secret' }));
      });
    }

    @Sse('events-invalid')
    invalid(): Observable<MessageEvent> {
      throw new InvalidArgumentError({ argumentName: 'topic' });
    }
  }
  @Module({ controllers: [EventsController] })
  class EventsModule {}
  return EventsModule;
}

function read(world: ScenarioContext, path: string, options: ReadOptions = {}): Promise<StreamResult> {
  const state = world.require<SseState>('sse-state');
  const port = world.require<number>('app-port');
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest({ host: '127.0.0.1', port, path, headers: options.headers ?? {} }, (incoming) => {
      const result: StreamResult = { status: incoming.statusCode ?? 0, headers: incoming.headers, events: [], errors: [] };
      let buffer = '';
      incoming.setEncoding('utf8');
      incoming.on('data', (chunk: string) => {
        const frames = `${buffer}${chunk}`.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const lines = frame.split('\n');
          const data = lines.find((line) => line.startsWith('data: '));
          if (data === undefined) continue;
          if (lines.includes('event: error')) {
            result.errors.push(data.slice('data: '.length));
            continue;
          }
          result.events.push(data.slice('data: '.length));
          state.acknowledged = true;
        }
        if (options.stopAfter !== undefined && result.events.length >= options.stopAfter) {
          result.events.length = options.stopAfter;
          incoming.destroy();
          resolve(result);
        }
      });
      incoming.on('end', () => resolve(result));
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

async function serveEvents(world: ScenarioContext, configure: (config: BaseConfig) => void = () => {}): Promise<void> {
  const state: SseState = { acknowledged: false, arrivedEarly: false, closed: false };
  world.store('sse-state', state);
  await serve(world, sseModule(state), configure);
}

async function readInto(world: ScenarioContext, path: string, options: ReadOptions = {}): Promise<void> {
  world.store('stream', await read(world, path, options));
}

function result(world: ScenarioContext): StreamResult {
  return world.require<StreamResult>('stream');
}

Given('a NestJS app with a server-sent events endpoint', async function (this: ScenarioContext) {
  await serveEvents(this);
});

Given('a NestJS app with GZip middleware enabled and a server-sent events endpoint', async function (this: ScenarioContext) {
  await serveEvents(this, (config) => {
    config.HTTP.GZIP.IS_ENABLED = true;
    config.HTTP.GZIP.MINIMUM_SIZE = 0;
  });
});

Given(
  'a NestJS app with TrustedHost middleware enabled for {string} and a server-sent events endpoint',
  async function (this: ScenarioContext, host: string) {
    await serveEvents(this, (config) => {
      config.HTTP.TRUSTED_HOST.IS_ENABLED = true;
      config.HTTP.TRUSTED_HOST.ALLOWED_HOSTS = [host];
    });
  },
);

When('the client reads {int} server-sent events', async function (this: ScenarioContext, count: number) {
  await readInto(this, '/events', { headers: { 'accept-encoding': 'gzip' }, stopAfter: count });
});

When('the client reads a server-sent events stream that fails after the first event', async function (this: ScenarioContext) {
  await readInto(this, '/events-fail');
});

When(
  'the client reads {int} of an endless server-sent events stream and disconnects',
  async function (this: ScenarioContext, count: number) {
    await readInto(this, '/events-endless', { stopAfter: count });
  },
);

When('{int} clients read {int} server-sent events concurrently', async function (this: ScenarioContext, clients: number, count: number) {
  const reads = Array.from({ length: clients }, () => read(this, '/events', { stopAfter: count }));
  this.store('streams', await Promise.all(reads));
});

When(
  'the client reads {int} server-sent events from origin {string}',
  async function (this: ScenarioContext, count: number, origin: string) {
    await readInto(this, '/events', { headers: { origin }, stopAfter: count });
  },
);

When(
  'the client reads {int} server-sent events with host {string}',
  async function (this: ScenarioContext, count: number, host: string) {
    await readInto(this, '/events', { headers: { host }, stopAfter: count });
  },
);

When('the client reads a server-sent events stream that is rejected before it starts', async function (this: ScenarioContext) {
  await readInto(this, '/events-invalid');
});

When(
  /^the client reads a server-sent events stream that fails after the first event with (a plain error|a database error)$/,
  async function (this: ScenarioContext, failure: string) {
    const captured: string[] = [];
    const original = Object.getOwnPropertyDescriptor(Logger.prototype, 'error');
    Logger.prototype.error = (message: unknown): void => {
      captured.push(String(message));
    };
    this.onCleanup(() => {
      if (original !== undefined) Object.defineProperty(Logger.prototype, 'error', original);
    });
    this.store('captured', captured);
    await readInto(this, failure === 'a plain error' ? '/events-fail' : '/events-fail-database');
  },
);

Then('the client should have received an error event with code {string}', function (this: ScenarioContext, code: string) {
  const errors = result(this).errors.map((entry) => JSON.parse(entry) as { code?: string; details?: unknown });
  assert.deepEqual(errors.map((entry) => entry.code), [code]);
  assert.equal(errors[0]?.details, undefined);
});

Then('the event stream should not contain {string}', function (this: ScenarioContext, text: string) {
  assert.equal(JSON.stringify([result(this).events, result(this).errors]).includes(text), false);
});

Then('the error {string} should have been captured', function (this: ScenarioContext, message: string) {
  assert.ok(this.require<string[]>('captured').some((line) => line.startsWith('An exception occurred:') && line.includes(message)));
});

Then('the response should be an event stream', function (this: ScenarioContext) {
  assert.equal(result(this).status, 200);
  assert.ok(String(result(this).headers['content-type']).startsWith('text/event-stream'));
});

Then('the client should have received the events {string}', function (this: ScenarioContext, events: string) {
  assert.deepEqual(result(this).events, events.split(','));
});

Then('the client should have received no events', function (this: ScenarioContext) {
  assert.deepEqual(result(this).events, []);
});

Then('every client should have received the events {string}', function (this: ScenarioContext, events: string) {
  for (const entry of this.require<StreamResult[]>('streams')) assert.deepEqual(entry.events, events.split(','));
});

Then('the first event should have arrived before the stream finished', function (this: ScenarioContext) {
  assert.equal(this.require<SseState>('sse-state').arrivedEarly, true);
});

Then('the response should not be compressed', function (this: ScenarioContext) {
  assert.equal(result(this).headers['content-encoding'], undefined);
});

Then('the server should stop producing events', async function (this: ScenarioContext) {
  const state = this.require<SseState>('sse-state');
  const deadline = Date.now() + ACKNOWLEDGE_TIMEOUT_MS;
  while (!state.closed && Date.now() < deadline) await delay(10);
  assert.equal(state.closed, true);
});

Then('the response should allow origin {string}', function (this: ScenarioContext, origin: string) {
  assert.equal(result(this).headers['access-control-allow-origin'], origin);
});

Then('the response should not allow any origin', function (this: ScenarioContext) {
  assert.equal(result(this).headers['access-control-allow-origin'], undefined);
});

Then('the event stream request should return status code {int}', function (this: ScenarioContext, status: number) {
  assert.equal(result(this).status, status);
});
