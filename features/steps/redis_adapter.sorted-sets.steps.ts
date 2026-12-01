import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { ZAddOptions } from '@archinest/redis';
import { parseMapping, redisOf, resultOf, setResult, splitList } from '../support/redis-context.js';
import type { ScenarioContext } from '../support/world.js';

function parseScores(text: string): Record<string, number> {
  return Object.fromEntries(Object.entries(parseMapping(text)).map(([member, score]) => [member, Number(score)]));
}

When('I zadd members {string} to sorted set {string} in {word}', async function (this: ScenarioContext, members: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zadd(name, parseScores(members)));
});

When(
  'I zadd members {string} to sorted set {string} with the option {string} in {word}',
  async function (this: ScenarioContext, members: string, name: string, option: string, _kind: string) {
    const options: ZAddOptions = { [option]: true, ch: true };
    setResult(this, await redisOf(this).sortedSets.zadd(name, parseScores(members), options));
  },
);

Then('the zadd added count should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

Then('the sorted set {string} should have {int} members', async function (this: ScenarioContext, name: string, count: number) {
  assert.equal(await redisOf(this).sortedSets.zcard(name), count);
});

When('I get zscore of {string} in sorted set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zscore(name, member));
});

Then('the zscore should be {float}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I get zrank of {string} in sorted set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrank(name, member));
});

Then('the zrank should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I zrange sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, start: number, end: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrange(name, start, end));
});

When(
  'I zrange sorted set {string} with scores from {int} to {int} in {word}',
  async function (this: ScenarioContext, name: string, start: number, end: number, _kind: string) {
    const scored = await redisOf(this).sortedSets.zrange(name, start, end, { withScores: true });
    setResult(this, scored.map((entry) => `${entry.member}=${entry.score}`).join(','));
  },
);

When('I zrevrange sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, start: number, end: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrevrange(name, start, end));
});

When('I zrangebyscore sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, min: number, max: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrangebyscore(name, min, max));
});

When('I zrangebyscore sorted set {string} from {string} to {string} in {word}', async function (this: ScenarioContext, name: string, min: string, max: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrangebyscore(name, min, max));
});

Then('the zrange members should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected));
});

When('I zcount sorted set {string} from {int} to {int} in {word}', async function (this: ScenarioContext, name: string, min: number, max: number, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zcount(name, min, max));
});

Then('the zcount should be {int}', function (this: ScenarioContext, expected: number) {
  assert.equal(resultOf<number>(this), expected);
});

When('I zincrby {int} {string} in sorted set {string} in {word}', async function (this: ScenarioContext, amount: number, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zincrby(name, amount, member));
});

When('I zrem {string} from sorted set {string} in {word}', async function (this: ScenarioContext, member: string, name: string, _kind: string) {
  setResult(this, await redisOf(this).sortedSets.zrem(name, member));
});

When('I zpopmax from sorted set {string} in {word}', async function (this: ScenarioContext, name: string, _kind: string) {
  setResult(this, (await redisOf(this).sortedSets.zpopmax(name)).map((entry) => entry.member));
});

When('I zpopmin {int} from sorted set {string} in {word}', async function (this: ScenarioContext, count: number, name: string, _kind: string) {
  setResult(this, (await redisOf(this).sortedSets.zpopmin(name, count)).map((entry) => entry.member));
});

Then('the zpop result should be {string}', function (this: ScenarioContext, expected: string) {
  assert.deepEqual(resultOf<string[]>(this), splitList(expected));
});

When(
  'I zunion {string} and {string} with aggregate {string} in {word}',
  async function (this: ScenarioContext, first: string, second: string, aggregate: 'SUM' | 'MIN' | 'MAX', _kind: string) {
    const scored = await redisOf(this).sortedSets.zunion([first, second], { withScores: true, aggregate });
    setResult(this, scored.map((entry) => `${entry.member}=${entry.score}`).join(','));
  },
);

When(
  'I zinter {string} and {string} with aggregate {string} in {word}',
  async function (this: ScenarioContext, first: string, second: string, aggregate: 'SUM' | 'MIN' | 'MAX', _kind: string) {
    const scored = await redisOf(this).sortedSets.zinter([first, second], { withScores: true, aggregate });
    setResult(this, scored.map((entry) => `${entry.member}=${entry.score}`).join(','));
  },
);

Then('the zrange scored members should be {string}', function (this: ScenarioContext, expected: string) {
  assert.equal(resultOf<string>(this), expected);
});
