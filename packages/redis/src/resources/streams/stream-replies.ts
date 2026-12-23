import type { StreamBatch, StreamEntry } from './streams.types.js';

export function parseFields(reply: unknown): Record<string, string> | null {
  if (reply === null || reply === undefined) return null;
  if (reply instanceof Map) {
    return Object.fromEntries([...reply].map(([field, value]) => [String(field), String(value)]));
  }
  if (!Array.isArray(reply)) {
    return Object.fromEntries(Object.entries(reply as Record<string, unknown>).map(([field, value]) => [field, String(value)]));
  }
  const fields: Record<string, string> = {};
  for (let index = 0; index + 1 < reply.length; index += 2) fields[String(reply[index])] = String(reply[index + 1]);
  return fields;
}

export function parseEntries(reply: unknown): StreamEntry[] {
  if (!Array.isArray(reply)) return [];
  return reply.flatMap((entry) => {
    if (!Array.isArray(entry)) return [];
    const [id, fields, idle, deliveries] = entry as [unknown, unknown, unknown?, unknown?];
    return [
      {
        id: String(id),
        fields: parseFields(fields),
        ...(idle === undefined ? {} : { idleMs: Number(idle) }),
        ...(deliveries === undefined ? {} : { deliveryCount: Number(deliveries) }),
      },
    ];
  });
}

function pairs(reply: unknown): [unknown, unknown][] {
  if (reply instanceof Map) return [...reply];
  if (!Array.isArray(reply)) return Object.entries(reply as Record<string, unknown>);
  if (reply.every((item) => Array.isArray(item))) return reply as [unknown, unknown][];
  const result: [unknown, unknown][] = [];
  for (let index = 0; index + 1 < reply.length; index += 2) result.push([reply[index], reply[index + 1]]);
  return result;
}

export function parseBatches(reply: unknown): StreamBatch[] {
  if (reply === null || reply === undefined) return [];
  return pairs(reply).map(([stream, entries]) => ({ stream: String(stream), entries: parseEntries(entries) }));
}
