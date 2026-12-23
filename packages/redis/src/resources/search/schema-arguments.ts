import { RedisIndexType } from '@archinest/core';
import type { IndexFieldConfig, IndexSchemaDto, VectorFieldConfig } from '@archinest/core';

export type CommandArgument = string | number | Buffer;

function vectorAttributes(field: VectorFieldConfig): CommandArgument[] {
  const attributes: [string, CommandArgument | undefined][] = [
    ['TYPE', field.vectorType],
    ['DIM', field.dim],
    ['DISTANCE_METRIC', field.distanceMetric],
    ['M', field.m],
    ['EF_CONSTRUCTION', field.efConstruction],
    ['EF_RUNTIME', field.efRuntime],
    ['EPSILON', field.epsilon],
    ['COMPRESSION', field.compression],
    ['CONSTRUCTION_WINDOW_SIZE', field.constructionWindowSize],
    ['GRAPH_MAX_DEGREE', field.graphMaxDegree],
    ['SEARCH_WINDOW_SIZE', field.searchWindowSize],
    ['TRAINING_THRESHOLD', field.trainingThreshold],
    ['REDUCE', field.reduce],
  ];
  return attributes.flatMap(([name, value]) => (value === undefined ? [] : [name, value]));
}

function fieldType(field: IndexFieldConfig): CommandArgument[] {
  switch (field.fieldType) {
    case 'text':
      return ['TEXT'];
    case 'numeric':
      return ['NUMERIC'];
    case 'tag':
      return field.separator === undefined ? ['TAG'] : ['TAG', 'SEPARATOR', field.separator];
    case 'vector': {
      const attributes = vectorAttributes(field);
      return ['VECTOR', field.algorithm, attributes.length, ...attributes];
    }
  }
}

export function fieldArguments(fields: readonly IndexFieldConfig[], indexType?: RedisIndexType): CommandArgument[] {
  return fields.flatMap((field) => {
    const name = indexType === RedisIndexType.Json ? [`$.${field.name}`, 'AS', field.name] : [field.name];
    return [...name, ...fieldType(field)];
  });
}

export function createIndexArguments(
  indexName: string,
  schema: IndexSchemaDto,
  prefix: string,
  indexType: RedisIndexType,
): CommandArgument[] {
  return [indexName, 'ON', indexType, 'PREFIX', 1, prefix, 'SCHEMA', ...fieldArguments(schema.fields, indexType)];
}
