import { describe, expect, it } from 'vitest';
import { parseAggregateReply, parseInfoReply, parseSearchReply } from './search-replies.js';

const b = (text: string): Buffer => Buffer.from(text);

describe('search replies', () => {
  it('reads the counted and the map shape of a search reply alike', () => {
    const fields = [b('title'), b('Redis'), b('score'), b('0.25')];
    const expected = { total: 1, hits: [{ docId: 'd:1', score: 0.25, fields: { title: 'Redis', score: '0.25' } }], warnings: [] };
    expect(parseSearchReply([1, b('d:1'), fields])).toEqual(expected);
    expect(
      parseSearchReply([
        b('attributes'), [], b('results'), [[b('id'), b('d:1'), b('extra_attributes'), fields, b('values'), []]],
        b('total_results'), 1, b('warning'), [],
      ]),
    ).toEqual(expected);
  });

  it('keeps bytes that are not UTF-8 and names the JSON root', () => {
    const blob = Buffer.from([0xff, 0xfe]);
    const [hit] = parseSearchReply([1, b('d:1'), [b('embedding'), blob, b('$'), b('{}')]]).hits;
    expect(hit?.fields).toEqual({ embedding: blob, json: '{}' });
  });

  it('turns collected entries into objects', () => {
    const reply = [1, [b('kind'), b('book'), b('entries'), [[b('value'), b('video')]]]];
    expect(parseAggregateReply(reply, 'entries')).toEqual({
      total: 1,
      rows: [{ kind: 'book', entries: [{ value: 'video' }] }],
    });
  });

  it('keeps the index definition as an object', () => {
    const info = parseInfoReply([b('index_definition'), [b('key_type'), b('JSON')], b('num_docs'), 2]);
    expect(info).toEqual({ index_definition: { key_type: 'JSON' }, num_docs: 2 });
  });
});
