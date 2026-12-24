export const ENV_DELIMITER = '__';

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type ConfigNode = Record<string, unknown>;

export function isNode(value: unknown): value is ConfigNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

export function isRecord(value: unknown): value is ConfigNode {
  return isNode(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export function parseObject(raw: string): ConfigNode | undefined {
  if (!raw.trim().startsWith('{')) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isNode(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function parsePairs(raw: string): ConfigNode | undefined {
  if (raw.trim().startsWith('{')) return undefined;
  const pairs = raw.split(',').map((pair) => pair.trim()).filter((pair) => pair !== '');
  if (pairs.some((pair) => pair.indexOf('=') < 1)) return undefined;
  return Object.fromEntries(pairs.map((pair) => [pair.slice(0, pair.indexOf('=')).trim(), pair.slice(pair.indexOf('=') + 1).trim()]));
}

function isSection(value: unknown): value is ConfigNode {
  return isNode(value) && !isRecord(value);
}

export function flattenTree(target: unknown, tree: ConfigNode, prefix = ''): [string, string][] {
  const node = isNode(target) ? target : {};
  return Object.entries(tree).flatMap(([key, value]): [string, string][] => {
    if (value === null || value === undefined) return [];
    const name = `${prefix}${key}`;
    if (isNode(value) && isSection(node[key])) return flattenTree(node[key], value, `${name}${ENV_DELIMITER}`);
    return [[name, typeof value === 'string' ? value : JSON.stringify(value)]];
  });
}
