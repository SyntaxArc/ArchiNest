import { describe, expect, it } from 'vitest';
import { parseBatches, parseEntries } from './stream-replies.js';

const entry = ['1-0', ['name', 'ada']];
const parsed = [{ stream: 'events', entries: [{ id: '1-0', fields: { name: 'ada' } }] }];

describe('parseBatches', () => {
  it.each([
    ['a RESP2 array', [['events', [entry]]]],
    ['a flat array', ['events', [entry]]],
    ['a map', new Map([['events', [entry]]])],
    ['an object', { events: [entry] }],
  ])('reads %s', (_shape, reply) => {
    expect(parseBatches(reply)).toEqual(parsed);
  });

  it('reads a timed out read as no batches', () => {
    expect(parseBatches(null)).toEqual([]);
  });
});

describe('parseEntries', () => {
  it('keeps the claim details and marks deleted entries', () => {
    expect(parseEntries([['1-0', null, 250, 2]])).toEqual([{ id: '1-0', fields: null, idleMs: 250, deliveryCount: 2 }]);
  });
});
