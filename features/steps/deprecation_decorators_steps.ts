import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  ClassDeprecationError,
  ClassDeprecationWarning,
  DeprecationError,
  LanguageType,
  MethodDeprecationError,
  MethodDeprecationWarning,
} from '@archinest/core';
import type { DeprecationErrorOptions } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

interface Legacy {
  oldMethod(): string;
  legacyMethod(): void;
}

type LegacyClass = new (value: number) => { value: number };

function warningMethod(world: ScenarioContext, message?: string): void {
  class Service {
    @MethodDeprecationWarning(message)
    oldMethod(): string {
      return 'old-result';
    }
  }
  world.store('warning-target', new Service());
}

function warningClass(world: ScenarioContext, message?: string): void {
  @ClassDeprecationWarning(message)
  class OldClass {
    constructor(readonly value: number) {}
  }
  world.store('warning-target', OldClass);
}

function errorMethod(world: ScenarioContext, options?: DeprecationErrorOptions): void {
  const ran = { value: false };
  class Service {
    @MethodDeprecationError(options)
    legacyMethod(): void {
      ran.value = true;
    }
  }
  world.store('error-target', new Service());
  world.store('error-body-ran', ran);
}

function errorClass(world: ScenarioContext, options?: DeprecationErrorOptions): void {
  @ClassDeprecationError(options)
  class LegacyClass {
    readonly ready = true;
  }
  world.store('error-target', LegacyClass);
}

Given('a method decorated with method_deprecation_warning without a message', function (this: ScenarioContext) {
  warningMethod(this);
});

Given('a method decorated with method_deprecation_warning with message {string}', function (this: ScenarioContext, message: string) {
  warningMethod(this, message);
});

Given('a class decorated with class_deprecation_warning without a message', function (this: ScenarioContext) {
  warningClass(this);
});

Given('a class decorated with class_deprecation_warning with message {string}', function (this: ScenarioContext, message: string) {
  warningClass(this, message);
});

Given('a method decorated with method_deprecation_error without arguments', function (this: ScenarioContext) {
  errorMethod(this);
});

Given(
  'a method decorated with method_deprecation_error with operation {string} and language {word}',
  function (this: ScenarioContext, operation: string, lang: keyof typeof LanguageType) {
    errorMethod(this, { operation, lang: lang === 'FA' ? LanguageType.Fa : LanguageType.En });
  },
);

Given('a class decorated with class_deprecation_error without arguments', function (this: ScenarioContext) {
  errorClass(this);
});

Given(
  'a class decorated with class_deprecation_error with operation {string} and language {word}',
  function (this: ScenarioContext, operation: string, lang: keyof typeof LanguageType) {
    errorClass(this, { operation, lang: lang === 'FA' ? LanguageType.Fa : LanguageType.En });
  },
);

async function record(world: ScenarioContext, action: () => unknown): Promise<void> {
  const warnings: Error[] = [];
  const listener = (warning: Error): void => {
    if (warning.name === 'DeprecationWarning') warnings.push(warning);
  };
  process.on('warning', listener);
  try {
    world.store('deprecation-result', action());
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('warning', listener);
  }
  world.store('deprecation-warnings', warnings);
}

When('the deprecated-warning method is called', async function (this: ScenarioContext) {
  const target = this.require<Legacy>('warning-target');
  await record(this, () => target.oldMethod());
});

When('the deprecated-warning method is called {int} times', async function (this: ScenarioContext, count: number) {
  const target = this.require<Legacy>('warning-target');
  await record(this, () => Array.from({ length: count }, () => target.oldMethod()));
});

When('the deprecated-warning class is instantiated with value {int}', async function (this: ScenarioContext, value: number) {
  const Target = this.require<LegacyClass>('warning-target');
  await record(this, () => new Target(value));
});

When('the deprecated-error method is called', async function (this: ScenarioContext) {
  const target = this.require<Legacy>('error-target');
  this.store('deprecation-error', await captureError(() => target.legacyMethod()));
});

When('the deprecated-error class is instantiated', async function (this: ScenarioContext) {
  const Target = this.require<new () => object>('error-target');
  this.store('deprecation-error', await captureError(() => new Target()));
});

function warnings(world: ScenarioContext): Error[] {
  return world.require<Error[]>('deprecation-warnings');
}

Then('the deprecation result is {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.get('deprecation-result'), expected);
});

Then('the deprecated-warning instance holds value {int}', function (this: ScenarioContext, value: number) {
  assert.equal(this.require<{ value: number }>('deprecation-result').value, value);
});

Then('exactly one DeprecationWarning was emitted', function (this: ScenarioContext) {
  assert.equal(warnings(this).length, 1);
});

Then('{int} DeprecationWarnings were emitted', function (this: ScenarioContext, count: number) {
  assert.equal(warnings(this).length, count);
});

Then('the deprecation warning text is {string}', function (this: ScenarioContext, text: string) {
  assert.equal(warnings(this)[0]?.message, text);
});

Then('the deprecation warning points at the calling code', function (this: ScenarioContext) {
  assert.match(warnings(this)[0]?.stack ?? '', /deprecation_decorators_steps\.ts/);
});

Then('the deprecated-error method body did not run', function (this: ScenarioContext) {
  assert.equal(this.require<{ value: boolean }>('error-body-ran').value, false);
});

Then('a DeprecationError is raised', function (this: ScenarioContext) {
  assert.ok(this.get('deprecation-error') instanceof DeprecationError);
});

Then('the deprecation error code is {string}', function (this: ScenarioContext, code: string) {
  assert.equal(this.require<DeprecationError>('deprecation-error').code, code);
});

Then('the deprecation error names feature {string}', function (this: ScenarioContext, feature: string) {
  assert.equal(this.require<DeprecationError>('deprecation-error').details?.['deprecatedFeature'], feature);
});

Then('the deprecation error message is {string}', function (this: ScenarioContext, message: string) {
  assert.equal(this.require<DeprecationError>('deprecation-error').message, message);
});
