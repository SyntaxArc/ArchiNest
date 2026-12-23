import { isUtf8 } from 'node:buffer';
import { RedisIndexType } from '@archinest/core';
import type { AggregationResult, SearchHitDto, SearchResultDto } from '@archinest/core';

export function textOf(value: unknown): string {
  return Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
}

export function decode(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  return Array.isArray(value) ? value.map(decode) : value;
}

export function binarySafe(value: unknown): string | Buffer {
  if (!Buffer.isBuffer(value)) return String(value);
  return isUtf8(value) ? value.toString('utf8') : value;
}

export function pairs(reply: unknown): [string, unknown][] {
  if (!Array.isArray(reply)) return Object.entries((reply ?? {}) as Record<string, unknown>);
  const entries: [string, unknown][] = [];
  for (let index = 0; index + 1 < reply.length; index += 2) entries.push([textOf(reply[index]), reply[index + 1]]);
  return entries;
}

const asMap = (reply: unknown): Map<string, unknown> => new Map(pairs(reply));

function documentFields(reply: unknown): Record<string, string | Buffer> {
  return Object.fromEntries(
    pairs(reply ?? []).map(([name, value]) => [name === '$' ? 'json' : name, binarySafe(value)]),
  );
}

function hit(id: unknown, fieldsReply: unknown): SearchHitDto {
  const fields = documentFields(fieldsReply);
  const score = fields['score'];
  return { docId: textOf(id), ...(score === undefined ? {} : { score: Number(score) }), fields };
}

const isCounted = (reply: unknown): reply is [number, ...unknown[]] =>
  Array.isArray(reply) && typeof reply[0] === 'number';

export function parseSearchReply(reply: unknown): SearchResultDto {
  if (isCounted(reply)) {
    const hits: SearchHitDto[] = [];
    for (let index = 1; index < reply.length; index += 2) hits.push(hit(reply[index], reply[index + 1]));
    return { total: reply[0], hits, warnings: [] };
  }
  const map = asMap(reply);
  const hits = ((map.get('results') ?? []) as unknown[]).map((entry) => {
    const result = asMap(entry);
    return hit(result.get('id'), result.get('extra_attributes'));
  });
  const warnings = ((map.get('warning') ?? []) as unknown[]).map(textOf);
  return { total: Number(map.get('total_results') ?? hits.length), hits, warnings };
}

function aggregateRow(reply: unknown, collected: string | undefined): Record<string, unknown> {
  return Object.fromEntries(
    pairs(reply).map(([name, value]) => [
      name,
      name === collected && Array.isArray(value)
        ? value.map((entry) => Object.fromEntries(pairs(entry).map(([key, item]) => [key, decode(item)])))
        : decode(value),
    ]),
  );
}

export function parseAggregateReply(reply: unknown, collected?: string): AggregationResult {
  if (isCounted(reply)) {
    return { total: reply[0], rows: reply.slice(1).map((row) => aggregateRow(row, collected)) };
  }
  const map = asMap(reply);
  const rows = ((map.get('results') ?? []) as unknown[]).map((entry) =>
    aggregateRow(asMap(entry).get('extra_attributes') ?? entry, collected),
  );
  return { total: Number(map.get('total_results') ?? 0), rows };
}

export function parseInfoReply(reply: unknown): Record<string, unknown> {
  return Object.fromEntries(
    pairs(reply).map(([name, value]) => [
      name,
      name === 'index_definition' ? Object.fromEntries(pairs(value).map(([key, item]) => [key, decode(item)])) : decode(value),
    ]),
  );
}

export function indexTypeOf(info: Record<string, unknown>): RedisIndexType | undefined {
  const definition = info['index_definition'] as Record<string, unknown> | undefined;
  const keyType = definition?.['key_type'];
  return Object.values(RedisIndexType).find((type) => type === keyType);
}

export function parseNames(reply: unknown): string[] {
  const names = reply instanceof Set ? [...(reply as Set<unknown>)] : ((reply ?? []) as unknown[]);
  return [...new Set(names.map(textOf))];
}
