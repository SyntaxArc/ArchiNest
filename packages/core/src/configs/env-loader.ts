import { ConfigError } from './config-error.js';
import { ENV_DELIMITER, flattenTree, isNode, isRecord, parseObject, parsePairs } from './config-tree.js';
import type { ConfigNode, EnvSource } from './config-tree.js';
import { acceptsText } from './sections/section-fields.js';

function listOf(raw: string, path: string, issues: string[], current: unknown): unknown {
  const text = raw.trim();
  if (!text.startsWith('[')) return text.split(',').map((item) => item.trim()).filter((item) => item !== '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string' || typeof item === 'number')) {
    issues.push(`${path} must be a comma separated list or a JSON array of strings`);
    return current;
  }
  return parsed.map(String);
}

function recordOf(raw: string, path: string, issues: string[], current: unknown): unknown {
  const parsed = parseObject(raw) ?? parsePairs(raw);
  if (parsed !== undefined) return parsed;
  issues.push(`${path} must be a JSON object or a list of key=value pairs`);
  return current;
}

function coerce(raw: string, current: unknown, path: string, issues: string[]): unknown {
  switch (typeof current) {
    case 'number': {
      const parsed = Number(raw);
      if (Number.isNaN(parsed)) {
        issues.push(`${path} must be a number`);
        return current;
      }
      return parsed;
    }
    case 'boolean': {
      const normalized = raw.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['false', '0', 'no', 'off'].includes(normalized)) return false;
      issues.push(`${path} must be a boolean`);
      return current;
    }
    case 'object': {
      if (Array.isArray(current)) return listOf(raw, path, issues, current);
      if (isRecord(current)) return recordOf(raw, path, issues, current);
      issues.push(`${path} is a section and cannot be assigned a single value`);
      return current;
    }
    default:
      return raw;
  }
}

function assign(root: ConfigNode, segments: readonly string[], raw: string, path: string, issues: string[]): void {
  let cursor = root;
  for (const segment of segments.slice(0, -1)) {
    const next = cursor[segment];
    if (!isNode(next)) {
      issues.push(`${path} does not match any config field`);
      return;
    }
    cursor = next;
  }
  const field = segments[segments.length - 1] as string;
  if (!(field in cursor) || typeof cursor[field] === 'function') {
    issues.push(`${path} does not match any config field`);
    return;
  }
  cursor[field] = acceptsText(cursor, field) ? raw : coerce(raw, cursor[field], path, issues);
}

function collectIssues(node: ConfigNode, issues: string[]): void {
  const { validate } = node as { validate?: unknown };
  if (typeof validate === 'function') issues.push(...(validate.call(node) as string[]));
  for (const value of Object.values(node)) {
    if (isNode(value)) collectIssues(value, issues);
  }
}

function settingsOf(root: ConfigNode, env: EnvSource): [string, string][] {
  const settings: [string, string][] = [];
  for (const [name, raw] of Object.entries(env)) {
    if (raw === undefined || raw.trim() === '') continue;
    const [first, ...rest] = name.split(ENV_DELIMITER) as [string, ...string[]];
    if (!Object.hasOwn(root, first) || rest.includes('')) continue;
    if (rest.length > 0 || !isNode(root[first]) || isRecord(root[first])) {
      settings.push([name, raw]);
      continue;
    }
    settings.push(...flattenTree(root, { [first]: parseObject(raw) }));
  }
  return settings.sort(([a], [b]) => a.localeCompare(b));
}

function resolveSections(root: ConfigNode, assigned: ReadonlySet<string>, env: EnvSource): void {
  for (const [key, section] of Object.entries(root)) {
    if (!isNode(section) || typeof section['resolve'] !== 'function') continue;
    section['resolve']((field: string) => assigned.has(`${key}${ENV_DELIMITER}${field}`), env);
  }
}

export function loadEnv<T extends object>(target: T, env: EnvSource): T {
  const issues: string[] = [];
  const root = target as ConfigNode;
  const settings = settingsOf(root, env);
  for (const [name, raw] of settings) assign(root, name.split(ENV_DELIMITER), raw, name, issues);
  resolveSections(root, new Set(settings.map(([name]) => name)), env);
  collectIssues(root, issues);
  if (issues.length > 0) throw new ConfigError(issues);
  return target;
}
