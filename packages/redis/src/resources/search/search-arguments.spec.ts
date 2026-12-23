import { AggregationDto, IndexSchemaDto, InvalidArgumentError, RedisIndexType, SearchQueryDto } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { aggregationArguments } from './aggregation-arguments.js';
import { searchArguments } from './query-arguments.js';
import { createIndexArguments } from './schema-arguments.js';
import { packVector, unpackVector } from './vectors.js';

describe('createIndexArguments', () => {
  it('prefixes JSON paths and counts vector attributes', () => {
    const schema = IndexSchemaDto.validate({
      fields: [
        { fieldType: 'tag', name: 'category' },
        { fieldType: 'vector', name: 'embedding', dim: 3 },
      ],
    });
    expect(createIndexArguments('idx', schema, 'p:', RedisIndexType.Json)).toEqual([
      'idx', 'ON', 'JSON', 'PREFIX', 1, 'p:', 'SCHEMA',
      '$.category', 'AS', 'category', 'TAG',
      '$.embedding', 'AS', 'embedding', 'VECTOR', 'HNSW', 6, 'TYPE', 'FLOAT32', 'DIM', 3, 'DISTANCE_METRIC', 'COSINE',
    ]);
  });

  it('rejects attributes the algorithm does not have', () => {
    const fields = [{ fieldType: 'vector', name: 'embedding', dim: 3, algorithm: 'FLAT', m: 4 }];
    expect(() => IndexSchemaDto.validate({ fields })).toThrow(InvalidArgumentError);
  });
});

describe('searchArguments', () => {
  it('builds a KNN query sorted by its score field', () => {
    const args = searchArguments('idx', SearchQueryDto.fromKnn([1, 0], { k: 2, returnFields: ['@title'] }));
    expect(args).toEqual([
      'idx', '*=>[KNN 2 @embedding $vec AS score]', 'RETURN', 1, 'title', 'SORTBY', 'score', 'ASC',
      'LIMIT', 0, 2, 'PARAMS', 2, 'vec', packVector([1, 0]), 'DIALECT', 2,
    ]);
  });

  it('puts the text query before the KNN clause of a hybrid search', () => {
    const query = SearchQueryDto.fromHybrid('database', [1], { filterExpr: '@category:{books}', textScorer: 'BM25' });
    const args = searchArguments('idx', query);
    expect(args[1]).toBe('(database) (@category:{books})=>[KNN 10 @embedding $vec AS score]');
    expect(args).toContain('SCORER');
  });

  it('joins a range clause with its filter', () => {
    const query = SearchQueryDto.fromRange([1], { radius: 0.5, filterExpr: '@category:{books}', filterMode: 'or' });
    expect(searchArguments('idx', query)[1]).toBe('(@category:{books}) | @embedding:[VECTOR_RANGE 0.5 $vec]');
  });

  it('escapes user text and rejects unsafe identifiers', () => {
    expect(SearchQueryDto.fromText('foo) (*').query).toBe('foo\\) \\(\\*');
    expect(() => SearchQueryDto.fromKnn([1], { vectorField: 'a) b' })).toThrow(InvalidArgumentError);
    expect(() => SearchQueryDto.validate({ returnFields: ['title} x'] })).toThrow(InvalidArgumentError);
  });
});

describe('aggregationArguments', () => {
  it('builds a COLLECT reducer with sorting and a limit', () => {
    const aggregation = AggregationDto.validate({
      groupBy: ['kind'],
      reduceField: 'entries',
      reduceFunction: 'COLLECT',
      collectFields: ['value', 'rank'],
      collectSortBy: 'rank',
      collectSortDirection: 'desc',
      collectLimit: [0, 2],
    });
    expect(aggregationArguments('idx', aggregation)).toEqual([
      'idx', '*', 'LOAD', 3, '@value', '@rank', '@kind', 'GROUPBY', 1, '@kind',
      'REDUCE', 'COLLECT', 11, 'FIELDS', 2, '@value', '@rank', 'SORTBY', 2, '@rank', 'DESC', 'LIMIT', 0, 2,
      'AS', 'entries', 'DIALECT', 2,
    ]);
  });

  it('refuses reducers the server helpers do not build', () => {
    expect(() => AggregationDto.validate({ reduceFunction: 'MEDIAN' })).toThrow(InvalidArgumentError);
  });
});

describe('vectors', () => {
  it('round trips float32 values', () => {
    expect(unpackVector(packVector([0.5, -2]), 2)).toEqual([0.5, -2]);
  });
});
