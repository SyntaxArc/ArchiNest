import { HybridQueryDto } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { hybridArguments, parseHybridReply } from './hybrid.js';

const vector = Buffer.from([1, 2, 3, 4]);

describe('hybridArguments', () => {
  it('builds the shortest KNN query', () => {
    const query = HybridQueryDto.validate({ search: { query: 'redis' }, vsim: { field: 'vector', k: 1 }, explainScore: true });

    expect(hybridArguments('idx', query, { vector })).toEqual([
      'idx', 'SEARCH', 'redis', 'VSIM', '@vector', '$vector', 'KNN', 2, 'K', 1, 'EXPLAINSCORE', 'PARAMS', 2, 'vector', vector,
    ]);
  });

  it('builds scorers, range search, combination, projection, paging, order and timeout', () => {
    const query = HybridQueryDto.validate({
      search: { query: '@title:redis', scorer: 'TFIDF', yieldScoreAs: 'text' },
      vsim: { field: '@embedding', vectorParam: 'vec', method: 'RANGE', radius: 0.5, epsilon: 0.1, filter: '@tag:{a}' },
      combine: { method: 'LINEAR', alpha: 0.7, beta: 0.3, yieldScoreAs: 'fused' },
      load: ['title'],
      offset: 2,
      limit: 5,
      sortBy: 'fused',
      sortDirection: 'DESC',
      timeoutMs: 100,
    });

    expect(hybridArguments('idx', query)).toEqual([
      'idx', 'SEARCH', '@title:redis', 'SCORER', 'TFIDF', 'YIELD_SCORE_AS', 'text',
      'VSIM', '@embedding', '$vec', 'RANGE', 4, 'RADIUS', 0.5, 'EPSILON', 0.1, 'FILTER', '@tag:{a}',
      'COMBINE', 'LINEAR', 4, 'ALPHA', 0.7, 'BETA', 0.3, 'YIELD_SCORE_AS', 'fused',
      'LOAD', 1, '@title', 'LIMIT', 2, 5, 'SORTBY', 2, '@fused', 'DESC', 'TIMEOUT', 100,
    ]);
  });
});

describe('parseHybridReply', () => {
  it('reads a flat reply with a score explanation', () => {
    const result = parseHybridReply([
      Buffer.from('total_results'), 1,
      Buffer.from('results'), [[Buffer.from('score'), [Buffer.from('0.5'), [Buffer.from('final score')]], Buffer.from('__key'), Buffer.from('doc')]],
      Buffer.from('warnings'), [],
      Buffer.from('execution_time'), Buffer.from('1.5'),
    ]);

    expect(result).toEqual({
      totalResults: 1,
      results: [{ score: [0.5, ['final score']], __key: 'doc' }],
      warnings: [],
      executionTime: 1.5,
    });
  });
});
