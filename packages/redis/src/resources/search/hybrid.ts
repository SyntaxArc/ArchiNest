import type { HybridCombineDto, HybridQueryDto, HybridResult } from '@archinest/core';
import type { CommandArgument } from './schema-arguments.js';
import { decode, pairs, textOf } from './search-replies.js';
import type {
  HybridCursorOptions,
  HybridCursorResult,
  HybridPostProcessing,
  HybridReducer,
  HybridSearchOptions,
} from './search.types.js';

const at = (field: string): string => (field.startsWith('@') ? field : `@${field}`);

function counted(entries: readonly (readonly [string, number | undefined])[]): CommandArgument[] {
  const tokens = entries.flatMap(([name, value]) => (value === undefined ? [] : [name, value]));
  return [tokens.length, ...tokens];
}

function combineArguments(combine: HybridCombineDto): CommandArgument[] {
  const settings: [string, number | undefined][] =
    combine.method === 'RRF'
      ? [['CONSTANT', combine.constant], ['WINDOW', combine.window]]
      : [['ALPHA', combine.alpha], ['BETA', combine.beta], ['WINDOW', combine.window]];
  return [
    'COMBINE',
    combine.method,
    ...counted(settings),
    ...(combine.yieldScoreAs === undefined ? [] : ['YIELD_SCORE_AS', combine.yieldScoreAs]),
  ];
}

function reducerArguments(reducer: HybridReducer): CommandArgument[] {
  const args = reducer.args ?? [];
  const alias = reducer.as === undefined ? [] : ['AS', reducer.as];
  return ['REDUCE', reducer.name, args.length, ...args, ...alias];
}

function groupArguments({ groupBy, apply = {} }: HybridPostProcessing): CommandArgument[] {
  const grouped =
    groupBy === undefined
      ? []
      : ['GROUPBY', groupBy.fields.length, ...groupBy.fields.map(at), ...(groupBy.reducers ?? []).flatMap(reducerArguments)];
  const applied = Object.entries(apply).flatMap(([alias, expression]) => ['APPLY', expression, 'AS', alias]);
  return [...grouped, ...applied];
}

function cursorArguments(cursor: HybridCursorOptions): CommandArgument[] {
  const count = cursor.count === undefined ? [] : ['COUNT', cursor.count];
  const maxIdle = cursor.maxIdleMs === undefined ? [] : ['MAXIDLE', cursor.maxIdleMs];
  return ['WITHCURSOR', ...count, ...maxIdle];
}

export function hybridArguments(
  indexName: string,
  query: HybridQueryDto,
  params: Readonly<Record<string, string | number | Buffer>> = {},
  options: HybridSearchOptions = {},
): CommandArgument[] {
  const { search, vsim } = query;
  const args: CommandArgument[] = [indexName, 'SEARCH', search.query];
  if (search.scorer !== undefined) args.push('SCORER', search.scorer);
  if (search.yieldScoreAs !== undefined) args.push('YIELD_SCORE_AS', search.yieldScoreAs);
  args.push('VSIM', at(vsim.field), `$${vsim.vectorParam}`);
  const method: [string, number | undefined][] =
    vsim.method === 'KNN'
      ? [['K', vsim.k], ['EF_RUNTIME', vsim.efRuntime]]
      : [['RADIUS', vsim.radius], ['EPSILON', vsim.epsilon]];
  if (method.some(([, value]) => value !== undefined)) args.push(vsim.method, ...counted(method));
  if (vsim.yieldScoreAs !== undefined) args.push('YIELD_SCORE_AS', vsim.yieldScoreAs);
  if (vsim.filter !== undefined) args.push('FILTER', vsim.filter);
  if (query.combine !== undefined) args.push(...combineArguments(query.combine));
  if (query.load !== undefined && query.load.length > 0) args.push('LOAD', query.load.length, ...query.load.map(at));
  const { postProcessing = {}, cursor } = options;
  args.push(...groupArguments(postProcessing));
  if (postProcessing.filter !== undefined) args.push('FILTER', postProcessing.filter);
  if (query.offset !== undefined || query.limit !== undefined) args.push('LIMIT', query.offset ?? 0, query.limit ?? 10);
  if (query.sortBy !== undefined) args.push('SORTBY', 2, at(query.sortBy), query.sortDirection);
  if (query.explainScore) args.push('EXPLAINSCORE');
  const entries = Object.entries(params);
  if (entries.length > 0) args.push('PARAMS', entries.length * 2, ...entries.flat());
  if (query.timeoutMs !== undefined) args.push('TIMEOUT', query.timeoutMs);
  if (cursor !== undefined) args.push(...cursorArguments(cursor));
  return args;
}

function row(reply: unknown): Record<string, unknown> {
  return Object.fromEntries(
    pairs(reply).map(([name, value]) => {
      if (name === 'score' && Array.isArray(value)) return [name, [Number(textOf(value[0])), decode(value[1])]];
      return [name, decode(value)];
    }),
  );
}

export function parseHybridReply(reply: unknown): HybridResult {
  const fields = new Map(pairs(reply));
  const results = (fields.get('results') ?? []) as unknown[];
  return {
    totalResults: Number(fields.get('total_results') ?? 0),
    results: results.map(row),
    warnings: ((fields.get('warnings') ?? []) as unknown[]).map(textOf),
    executionTime: Number(textOf(fields.get('execution_time') ?? 0)),
  };
}

export function parseHybridCursorReply(reply: unknown): HybridCursorResult {
  const fields = new Map(pairs(reply));
  return { searchCursorId: Number(textOf(fields.get('SEARCH'))), vsimCursorId: Number(textOf(fields.get('VSIM'))) };
}
