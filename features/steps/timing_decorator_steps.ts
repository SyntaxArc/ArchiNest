import assert from 'node:assert/strict';
import { ConsoleLogger, Logger } from '@nestjs/common';
import type { LogLevel, LoggerService } from '@nestjs/common';
import { Given, Then, When } from '@cucumber/cucumber';
import { TIMING_LOG_CONTEXT, Timing } from '@archinest/core';
import { captureError, sleep } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

interface Work {
  slowWork(first?: number, second?: number): Promise<string>;
}

const LEVELS: Record<string, LogLevel[] | undefined> = {
  NOTSET: undefined,
  DEBUG: ['debug', 'log', 'warn', 'error'],
  INFO: ['log', 'warn', 'error'],
  WARNING: ['warn', 'error'],
};

function build(world: ScenarioContext, behavior: () => Promise<void>): void {
  class Target implements Work {
    @Timing()
    async slowWork(first = 0, second = 0): Promise<string> {
      await behavior();
      return first === 0 && second === 0 ? 'result' : `result:${first + second}`;
    }
  }
  world.store('timing-target', new Target());
}

Given('a timing-decorated function that sleeps {float} seconds', function (this: ScenarioContext, seconds: number) {
  build(this, () => sleep(seconds * 1000 + 2));
});

Given('a timing-decorated function that raises ValueError', function (this: ScenarioContext) {
  build(this, async () => {
    await sleep(1);
    throw new RangeError('boom');
  });
});

Given('the root logging level is {word}', function (this: ScenarioContext, level: string) {
  const messages: string[] = [];
  const collector: LoggerService = {
    log: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: (message: unknown, context?: unknown) => {
      if (context === TIMING_LOG_CONTEXT) messages.push(String(message));
    },
  };
  const levels = LEVELS[level];
  Logger.overrideLogger(levels ?? ['verbose', 'debug', 'log', 'warn', 'error', 'fatal']);
  Logger.overrideLogger(collector);
  this.onCleanup(() => {
    Logger.overrideLogger(new ConsoleLogger());
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose', 'fatal']);
  });
  this.store('timing-messages', messages);
});

async function call(world: ScenarioContext, first?: number, second?: number): Promise<void> {
  const target = world.require<Work>('timing-target');
  world.store('timing-error', await captureError(async () => world.store('timing-result', await target.slowWork(first, second))));
}

When('the timing-decorated function is called', async function (this: ScenarioContext) {
  await call(this);
});

When(
  'the timing-decorated function is called with arguments {int} and {int}',
  async function (this: ScenarioContext, first: number, second: number) {
    await call(this, first, second);
  },
);

Then('the timing-decorated function returns {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('timing-error'), undefined);
  assert.equal(this.get('timing-result'), expected);
});

Then('the timing-decorated function raises ValueError', function (this: ScenarioContext) {
  assert.ok(this.get('timing-error') instanceof RangeError);
});

Then('one timing log message is recorded for {string}', function (this: ScenarioContext, name: string) {
  const messages = this.require<string[]>('timing-messages');
  assert.equal(messages.length, 1);
  assert.match(messages[0] ?? '', new RegExp(`^${name} took [0-9.]+ seconds to execute\\.$`));
});

Then('the timing log message reports at least {float} seconds', function (this: ScenarioContext, seconds: number) {
  const message = this.require<string[]>('timing-messages')[0] ?? '';
  assert.ok(Number(message.split(' took ')[1]?.split(' ')[0]) >= seconds);
});

Then('no timing log message is recorded', function (this: ScenarioContext) {
  assert.deepEqual(this.require<string[]>('timing-messages'), []);
});

Then('the timing-decorated function keeps its name {string}', function (this: ScenarioContext, name: string) {
  assert.equal(this.require<Work>('timing-target').slowWork.name, name);
});
