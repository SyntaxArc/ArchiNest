import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import {
  BaseConfig,
  DateRangeDto,
  DatetimeIntervalRangeDto,
  DatetimeRangeDto,
  DecimalRangeDto,
  ExactSearchOutputDto,
  IntegerRangeDto,
  InvalidArgumentError,
  SearchOutputDto,
} from '@archinest/core';
import { FeatureConfig, captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

type RangeClass = { validate(plain: object): unknown };

const RANGES: Record<string, RangeClass> = {
  integer: { validate: (plain) => IntegerRangeDto.validate(plain) },
  decimal: { validate: (plain) => DecimalRangeDto.validate(plain) },
  date: { validate: (plain) => DateRangeDto.validate(plain) },
  datetime: { validate: (plain) => DatetimeRangeDto.validate(plain) },
};

async function buildRange(world: ScenarioContext, build: () => unknown): Promise<void> {
  world.store('range-result', undefined);
  world.store(
    'range-error',
    await captureError(() => {
      world.store('range-result', build());
    }),
  );
}

When('a {word} range from {word} to {word} is built', async function (this: ScenarioContext, kind: string, from: string, to: string) {
  await buildRange(this, () => RANGES[kind]?.validate({ from, to }));
});

When(/^an integer range with only (a start|an end|no ends) is built$/, async function (this: ScenarioContext, openEnd: string) {
  const bounds: Record<string, object> = { 'a start': { from: 1 }, 'an end': { to: 5 }, 'no ends': {} };
  await buildRange(this, () => IntegerRangeDto.validate(bounds[openEnd] ?? {}));
});

When(
  'a decimal range is built from the text {string} up to the text {string}',
  async function (this: ScenarioContext, from: string, to: string) {
    await buildRange(this, () => DecimalRangeDto.validate({ from, to }));
  },
);

When(
  'an interval range of {word} from {int} to {int} hours ago is built',
  async function (this: ScenarioContext, interval: string, hoursFrom: number, hoursTo: number) {
    const now = Date.now();
    await buildRange(this, () =>
      DatetimeIntervalRangeDto.validate({
        from: new Date(now - hoursFrom * 3_600_000),
        to: new Date(now - hoursTo * 3_600_000),
        interval,
      }),
    );
  },
);

Then(/^the range should be (accepted|rejected)$/, function (this: ScenarioContext, outcome: string) {
  if (outcome === 'accepted') {
    assert.equal(this.get('range-error'), undefined);
    assert.ok(this.get('range-result') !== undefined);
  } else {
    assert.ok(this.get('range-error') instanceof InvalidArgumentError);
  }
});

When(
  'a search output of kind {word} with {int} rows and a threshold of {int} is built',
  function (this: ScenarioContext, kind: string, total: number, threshold: number) {
    const Base = kind === 'exact' ? ExactSearchOutputDto : SearchOutputDto;
    this.onCleanup(() => BaseConfig.clearGlobal());
    BaseConfig.setGlobal(FeatureConfig.load({ env: { POSTGRES__COUNT_THRESHOLD: String(threshold) } }));
    this.store('search-output', Base.validate({ totalCount: total }).toPlain());
  },
);

Then('the search output total should be {int}', function (this: ScenarioContext, total: number) {
  assert.equal(this.require<Record<string, unknown>>('search-output')['totalCount'], total);
});

Then('the search output estimate flag should be {word}', function (this: ScenarioContext, flag: string) {
  assert.equal(this.require<Record<string, unknown>>('search-output')['totalCountEstimated'], flag === 'true');
});
