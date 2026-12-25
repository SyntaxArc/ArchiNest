import { InvalidArgumentError } from '@archinest/core';
import type { ScyllaDBConfigSection } from '@archinest/core';

export interface Statement {
  query: string;
  params: unknown[];
}

type Columns = Readonly<Record<string, unknown>>;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function invalid(argumentName: string, reason: string): InvalidArgumentError {
  return new InvalidArgumentError({ argument: argumentName, reason });
}

export function identifier(value: string, argumentName: string): string {
  if (!IDENTIFIER.test(value)) throw invalid(argumentName, 'Identifier contains invalid characters');
  return value;
}

function identifiers(values: readonly string[], argumentName: string): string[] {
  if (values.length === 0) throw new InvalidArgumentError({ argument: argumentName });
  return values.map((value) => identifier(value, argumentName));
}

function nonNegative(value: number, argumentName: string): number {
  if (!Number.isInteger(value) || value < 0) throw invalid(argumentName, 'Value must be a non-negative integer');
  return value;
}

function assignments(values: Columns, argumentName: string, separator: string): string {
  return identifiers(Object.keys(values), argumentName)
    .map((key) => `${key} = ?`)
    .join(separator);
}

function using(ttl: number | undefined): string {
  return ttl === undefined ? '' : ` USING TTL ${nonNegative(ttl, 'ttl')}`;
}

export function insertStatement(table: string, data: Columns, ttl: number | undefined, ifNotExists: boolean): Statement {
  const name = identifier(table, 'table');
  const columns = identifiers(Object.keys(data), 'columns');
  const placeholders = columns.map(() => '?').join(', ');
  const condition = ifNotExists ? ' IF NOT EXISTS' : '';
  return { query: `INSERT INTO ${name} (${columns.join(', ')}) VALUES (${placeholders})${condition}${using(ttl)}`, params: Object.values(data) };
}

export function selectStatement(table: string, columns: readonly string[] | undefined, conditions: Columns | undefined, limit: number | undefined): Statement {
  const name = identifier(table, 'table');
  const list = columns === undefined || columns.length === 0 ? '*' : identifiers(columns, 'columns').join(', ');
  const filtered = conditions !== undefined && Object.keys(conditions).length > 0;
  let query = `SELECT ${list} FROM ${name}`;
  if (filtered) query += ` WHERE ${assignments(conditions, 'conditions', ' AND ')}`;
  if (limit !== undefined) {
    if (nonNegative(limit, 'limit') < 1) throw invalid('limit', 'Value must be a positive integer');
    query += ` LIMIT ${limit}`;
  }
  return { query, params: filtered ? Object.values(conditions) : [] };
}

export function updateStatement(table: string, data: Columns, conditions: Columns, ttl: number | undefined): Statement {
  const name = identifier(table, 'table');
  const query = `UPDATE ${name}${using(ttl)} SET ${assignments(data, 'data', ', ')} WHERE ${assignments(conditions, 'conditions', ' AND ')}`;
  return { query, params: [...Object.values(data), ...Object.values(conditions)] };
}

export function deleteStatement(table: string, conditions: Columns): Statement {
  const name = identifier(table, 'table');
  return { query: `DELETE FROM ${name} WHERE ${assignments(conditions, 'conditions', ' AND ')}`, params: Object.values(conditions) };
}

export function countStatement(table: string, conditions: Columns | undefined): Statement {
  const name = identifier(table, 'table');
  if (conditions === undefined || Object.keys(conditions).length === 0) return { query: `SELECT COUNT(*) FROM ${name}`, params: [] };
  return { query: `SELECT COUNT(*) FROM ${name} WHERE ${assignments(conditions, 'conditions', ' AND ')} ALLOW FILTERING`, params: Object.values(conditions) };
}

export function existsStatement(table: string, conditions: Columns): Statement {
  const name = identifier(table, 'table');
  const where = assignments(conditions, 'conditions', ' AND ');
  const first = Object.keys(conditions)[0] as string;
  return { query: `SELECT ${first} FROM ${name} WHERE ${where} LIMIT 1 ALLOW FILTERING`, params: Object.values(conditions) };
}

export function createKeyspaceStatement(
  config: ScyllaDBConfigSection,
  keyspace: string,
  replicationFactor: number | undefined,
): { query: string; singleReplica: boolean } {
  const name = identifier(keyspace, 'keyspace');
  const requested = replicationFactor === undefined ? undefined : nonNegative(replicationFactor, 'replicationFactor');
  const { STRATEGY, CONFIG } = config.REPLICATION;
  let replication: string;
  let factors: number[];
  if (STRATEGY === 'NetworkTopologyStrategy' && Object.keys(CONFIG).length > 0) {
    const centres = Object.entries(CONFIG).map(([centre, configured]) => ({
      centre: identifier(centre, 'replicationDatacenter'),
      factor: requested ?? nonNegative(configured, 'replicationFactor'),
    }));
    factors = centres.map(({ factor }) => factor);
    replication = ["'class': 'NetworkTopologyStrategy'", ...centres.map(({ centre, factor }) => `'${centre}': ${factor}`)].join(', ');
  } else {
    factors = [requested ?? 1];
    replication = `'class': 'SimpleStrategy', 'replication_factor': ${requested ?? 1}`;
  }
  return { query: `CREATE KEYSPACE IF NOT EXISTS ${name} WITH replication = {${replication}}`, singleReplica: Math.max(...factors) <= 1 };
}
