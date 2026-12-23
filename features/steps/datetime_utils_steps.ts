import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Given, Then, When } from '@cucumber/cucumber';
import { DatetimeConfigSection, DatetimeUtils } from '@archinest/core';
import { captureError } from '../test_helpers.js';
import type { ScenarioContext } from '../scenario_context.js';

interface HolidayApi {
  config: DatetimeConfigSection;
  calls: number;
}

async function holidayApi(world: ScenarioContext, invalid = false): Promise<HolidayApi> {
  const api: HolidayApi = { config: new DatetimeConfigSection(), calls: 0 };
  const server = createServer((request, response) => {
    api.calls += 1;
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    const [year, month, day] = ['year', 'month', 'day'].map((name) => Number(query.get(name)));
    const events = month === 1 && day === 1 ? [{ jalali_year: year, jalali_month: month, jalali_day: day, is_holiday: true }] : [];
    response.setHeader('content-type', 'application/json');
    response.end(invalid ? 'not json' : JSON.stringify({ data: { event_list: events } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  world.onCleanup(() => {
    server.closeAllConnections();
    server.close();
    DatetimeUtils.holidayCache.clear();
    DatetimeUtils.holidayCache.maxSize = 4096;
  });
  api.config.TIME_IR_API_ENDPOINT = `http://127.0.0.1:${(server.address() as AddressInfo).port}/calendar`;
  return api;
}

function datetime(world: ScenarioContext): Date {
  return world.require<Date>('datetime');
}

Given('a naive datetime {string}', function (this: ScenarioContext, value: string) {
  this.store('date-string', value);
});

Given('a datetime {string}', function (this: ScenarioContext, value: string) {
  this.store('datetime', DatetimeUtils.getDatetimeFromStringDatetime(value));
});

Given('a datetime string {string}', function (this: ScenarioContext, value: string) {
  this.store('date-string', value);
});

When('the datetime is ensured to be timezone aware', function (this: ScenarioContext) {
  this.store('result-datetime', DatetimeUtils.ensureTimezoneAware(this.require<string>('date-string')));
});

Then('the result should be in UTC timezone', function (this: ScenarioContext) {
  assert.equal(this.require<Date>('result-datetime').toISOString(), `${this.require<string>('date-string')}.000Z`);
});

When('the datetime is converted to a string', function (this: ScenarioContext) {
  this.store('result-string', DatetimeUtils.getStringDatetimeFromDatetime(datetime(this)));
});

Then('the resulting string should match the format {string}', function (this: ScenarioContext, format: string) {
  assert.equal(this.get('result-string'), DatetimeUtils.getStringDatetimeFromDatetime(datetime(this), format));
  assert.match(this.require<string>('result-string'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}$/);
});

When('the string is converted to a datetime object', function (this: ScenarioContext) {
  this.store('result-datetime', DatetimeUtils.getDatetimeFromStringDatetime(this.require<string>('date-string')));
});

Then('the resulting object should be a valid datetime', function (this: ScenarioContext) {
  assert.ok(Number.isFinite(this.require<Date>('result-datetime').getTime()));
});

When('the current UTC time is retrieved', function (this: ScenarioContext) {
  this.store('utc-now', DatetimeUtils.getDatetimeUtcNow());
});

Then('it should be a valid datetime', function (this: ScenarioContext) {
  assert.ok(this.require<unknown>('utc-now') instanceof Date);
});

When('the current epoch time is retrieved', function (this: ScenarioContext) {
  this.store('epoch-now', DatetimeUtils.getEpochTimeNow());
});

Then('it should be a valid integer timestamp', function (this: ScenarioContext) {
  assert.ok(Number.isInteger(this.require<number>('epoch-now')));
});

When('1 day is added', function (this: ScenarioContext) {
  this.store('result-datetime', DatetimeUtils.getDatetimeAfterGivenDatetimeOrNow({ days: 1, datetimeGiven: datetime(this) }));
});

When('1 day is subtracted', function (this: ScenarioContext) {
  this.store('result-datetime', DatetimeUtils.getDatetimeBeforeGivenDatetimeOrNow({ days: 1, datetimeGiven: datetime(this) }));
});

Then('the resulting datetime should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<Date>('result-datetime').getTime(), DatetimeUtils.getDatetimeFromStringDatetime(expected).getTime());
});

Given('a Gregorian date {string}', function (this: ScenarioContext, value: string) {
  this.store('target-date', value);
});

Given('a historical Gregorian date {string}', function (this: ScenarioContext, value: string) {
  this.store('target-date', value);
});

Given('an invalid Gregorian date {string}', function (this: ScenarioContext, value: string) {
  this.store('target-date', value);
});

Given("today's date in Gregorian calendar", function (this: ScenarioContext) {
  this.store('target-date', new Date().toISOString().slice(0, 10));
});

Given('a Gregorian date strictly after today', function (this: ScenarioContext) {
  this.store('target-date', new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
});

async function check(world: ScenarioContext, times: number, invalid = false): Promise<HolidayApi> {
  const api = await holidayApi(world, invalid);
  const target = world.require<string>('target-date');
  DatetimeUtils.holidayCache.clear();
  world.store(
    'error',
    await captureError(async () => {
      for (let index = 0; index < times; index += 1) {
        world.store(`holiday-${index}`, await DatetimeUtils.isHolidayInIran(target, api.config));
        if (index === 0) world.store('result', world.get(`holiday-${index}`));
      }
    }),
  );
  world.store('holiday-api', api);
  return api;
}

When('we check if the date is a holiday in Iran', async function (this: ScenarioContext) {
  await check(this, 1);
});

When('we check if the date is a holiday in Iran multiple times', async function (this: ScenarioContext) {
  await check(this, 2);
});

When('we check if the date is a holiday in Iran with cache verification', async function (this: ScenarioContext) {
  await check(this, 1);
  this.store('checked-at', Date.now());
});

When('we check the date while the API returns an invalid response', async function (this: ScenarioContext) {
  await check(this, 1, true);
});

Then('the result should be either True or False', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
  assert.equal(typeof this.get('holiday-0'), 'boolean');
});

Then('an error should be raised', function (this: ScenarioContext) {
  assert.ok(this.get('error') instanceof Error);
});

Then('the result should be cached, avoiding repeated API calls', function (this: ScenarioContext) {
  assert.equal(this.require<HolidayApi>('holiday-api').calls, 1);
  assert.equal(this.get('holiday-0'), this.get('holiday-1'));
});

function expectTtl(world: ScenarioContext, seconds: number): void {
  const expires = DatetimeUtils.holidayCache.expiresAt(world.require<string>('target-date'));
  assert.ok(expires !== undefined, 'no cache entry');
  assert.ok(Math.abs(expires.getTime() - world.require<number>('checked-at') - seconds * 1000) < 5000);
}

Then('the result should be cached with historical TTL', function (this: ScenarioContext) {
  expectTtl(this, new DatetimeConfigSection().HISTORICAL_CACHE_TTL);
});

Then('the result should be cached with standard TTL', function (this: ScenarioContext) {
  expectTtl(this, new DatetimeConfigSection().CACHE_TTL);
});

When('the string {string} is parsed with the format {string}', function (this: ScenarioContext, value: string, format: string) {
  this.store('parsed', DatetimeUtils.getDatetimeFromStringDatetime(value, format));
});

Then('the parsed datetime is {string} in UTC', function (this: ScenarioContext, expected: string) {
  assert.equal(this.require<Date>('parsed').toISOString(), expected.replace('+00:00', '.000Z'));
});

When('the date range from {string} to {string} is generated', function (this: ScenarioContext, start: string, end: string) {
  this.store(
    'generated-dates',
    [...DatetimeUtils.daterange(start, end)].map((day) => day.toISOString().slice(0, 10)),
  );
});

Then('the generated dates are {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(this.get('generated-dates'), expected === 'none' ? [] : expected.split(','));
});

Given('an expired holiday cache entry', function (this: ScenarioContext) {
  DatetimeUtils.holidayCache.clear();
  DatetimeUtils.holidayCache.store('2000-01-01', true, new Date(Date.now() - 86_400_000), new Date());
});

When('{int} concurrent callers read the holiday cache at the same time', async function (this: ScenarioContext, count: number) {
  const reads = Array.from({ length: count }, async () => {
    await Promise.resolve();
    return DatetimeUtils.holidayCache.read('2000-01-01', new Date());
  });
  this.store('error', await captureError(() => Promise.all(reads)));
});

Then('no caller raised an error', function (this: ScenarioContext) {
  assert.equal(this.get('error'), undefined);
});

Given('the holiday cache is limited to {int} entries', function (this: ScenarioContext, size: number) {
  DatetimeUtils.holidayCache.clear();
  DatetimeUtils.holidayCache.maxSize = size;
  this.onCleanup(() => {
    DatetimeUtils.holidayCache.clear();
    DatetimeUtils.holidayCache.maxSize = 4096;
  });
});

When('{int} holiday statuses are cached', function (this: ScenarioContext, count: number) {
  const now = new Date();
  for (let index = 1; index <= count; index += 1) {
    const key = `2030-01-${String(index).padStart(2, '0')}`;
    DatetimeUtils.holidayCache.store(key, false, new Date(now.getTime() + 3_600_000), now);
    this.store('last-cached', key);
  }
});

Then('the holiday cache holds at most {int} entries', function (this: ScenarioContext, size: number) {
  assert.ok(DatetimeUtils.holidayCache.size <= size);
});

Then('the most recently cached holiday is still present', function (this: ScenarioContext) {
  assert.ok(DatetimeUtils.holidayCache.has(this.require<string>('last-cached')));
});
