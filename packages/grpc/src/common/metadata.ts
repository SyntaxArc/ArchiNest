import { Metadata } from '@grpc/grpc-js';

export type MetadataDict = Record<string, string>;

function entryOf(item: unknown): [unknown, unknown] | undefined {
  if (Array.isArray(item)) return item.length >= 2 ? [item[0], item[1]] : undefined;
  if (typeof item !== 'object' || item === null || !('key' in item) || !('value' in item)) return undefined;
  return [item.key, item.value];
}

function entriesOf(metadata: Metadata | Iterable<unknown>): Iterable<unknown> {
  if (!(metadata instanceof Metadata)) return metadata;
  return Object.entries(metadata.toJSON()).flatMap(([key, values]) =>
    values.map((value) => [key, value] as [string, unknown]),
  );
}

function textOf(value: unknown): string {
  return value instanceof Uint8Array ? Buffer.from(value).toString('utf8').replaceAll('\uFFFD', '') : String(value);
}

export function invocationMetadataToDict(metadata: Metadata | Iterable<unknown>): MetadataDict {
  const result: MetadataDict = {};
  for (const item of entriesOf(metadata)) {
    const entry = entryOf(item);
    if (entry !== undefined) result[String(entry[0])] = textOf(entry[1]);
  }
  return result;
}

export function extractBearerTokenFromMetadata(metadata: Metadata | Iterable<unknown>): string | undefined {
  const entries = invocationMetadataToDict(metadata);
  const authorization = entries['authorization'] ?? entries['Authorization'];
  const match = authorization === undefined ? null : /^bearer +(.+)$/is.exec(authorization);
  const token = match?.[1]?.trim();
  return token === '' ? undefined : token;
}
