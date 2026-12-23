import type { AggregationDto } from '@archinest/core';
import type { CommandArgument } from './schema-arguments.js';

const reference = (name: string): string => `@${name.replace(/^@+/, '')}`;

export function collectAlias(aggregation: AggregationDto): string | undefined {
  return aggregation.reduceFunction === 'COLLECT' ? (aggregation.reduceField ?? 'collected') : undefined;
}

function collectArguments(aggregation: AggregationDto): CommandArgument[] {
  const fields = aggregation.collectFields.map(reference);
  const args: CommandArgument[] = fields.length === 0 ? ['FIELDS', '*'] : ['FIELDS', fields.length, ...fields];
  if (aggregation.collectSortBy !== undefined) {
    args.push('SORTBY', 2, reference(aggregation.collectSortBy), aggregation.collectSortDirection);
  }
  if (aggregation.collectLimit !== undefined) args.push('LIMIT', ...aggregation.collectLimit);
  return args;
}

function loadArguments(aggregation: AggregationDto): CommandArgument[] {
  if (aggregation.collectFields.length === 0) return ['LOAD', '*'];
  const sorted = aggregation.collectSortBy === undefined ? [] : [aggregation.collectSortBy];
  const names = [...aggregation.collectFields, ...(aggregation.groupBy ?? []), ...sorted];
  const fields = [...new Set(names.map(reference))];
  return ['LOAD', fields.length, ...fields];
}

export function aggregationArguments(indexName: string, aggregation: AggregationDto): CommandArgument[] {
  const args: CommandArgument[] = [indexName, aggregation.query];
  const groupBy = (aggregation.groupBy ?? []).map(reference);
  if (aggregation.reduceFunction === 'COLLECT') args.push(...loadArguments(aggregation));
  if (groupBy.length > 0 || aggregation.reduceFunction === 'COLLECT') {
    args.push('GROUPBY', groupBy.length, ...groupBy);
    if (aggregation.reduceFunction === 'COUNT') {
      args.push('REDUCE', 'COUNT', 0, 'AS', aggregation.reduceField ?? 'count');
    }
    const alias = collectAlias(aggregation);
    if (alias !== undefined) {
      const collect = collectArguments(aggregation);
      args.push('REDUCE', 'COLLECT', collect.length, ...collect, 'AS', alias);
    }
  }
  if (aggregation.sortBy !== undefined) {
    args.push('SORTBY', 2, reference(aggregation.sortBy), aggregation.sortDirection);
  }
  if (aggregation.limit !== undefined) args.push('LIMIT', 0, aggregation.limit);
  args.push('DIALECT', 2);
  return args;
}
