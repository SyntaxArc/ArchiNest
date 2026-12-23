import { usePaginationSettings } from '../adapters/base/sql/pagination.settings.js';
import { fillCountThresholds } from './sections/count-threshold.js';
import { PaginationConfigSection } from './sections/pagination.section.js';

export const ENV_DELIMITER = '__';

export type EnvSource = Readonly<Record<string, string | undefined>>;

export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid configuration:\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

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
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  if (isNode(parsed)) return parsed;
  issues.push(`${path} must be a JSON object`);
  return current;
}

function isRecord(value: unknown): boolean {
  return isNode(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function coerce(raw: string, current: unknown, path: string, issues: string[]): unknown {
  switch (typeof current) {
    case 'number': {
      const parsed = raw.trim() === '' ? Number.NaN : Number(raw);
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

function assign(root: Node, segments: readonly string[], raw: string, path: string, issues: string[]): void {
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
  cursor[field] = coerce(raw, cursor[field], path, issues);
}

function collectIssues(node: Node, prefix: string, issues: string[]): void {
  for (const [key, value] of Object.entries(node)) {
    if (!isNode(value)) continue;
    const validate = (value as { validate?: unknown }).validate;
    if (typeof validate === 'function') issues.push(...(validate.call(value) as string[]));
    collectIssues(value, `${prefix}${key}${ENV_DELIMITER}`, issues);
  }
}

export function loadEnv<T extends object>(target: T, env: EnvSource): T {
  const issues: string[] = [];
  const root = target as Node;
  const sections = new Set(Object.keys(root).filter((key) => isNode(root[key])));
  for (const [name, raw] of Object.entries(env).sort(([a], [b]) => a.localeCompare(b))) {
    if (raw === undefined || !name.includes(ENV_DELIMITER)) continue;
    const segments = name.split(ENV_DELIMITER);
    if (segments.some((segment) => segment === '')) continue;
    if (!sections.has(segments[0] as string)) continue;
    assign(root, segments, raw, name, issues);
  }
  collectIssues(root, '', issues);
  if (issues.length > 0) throw new ConfigError(issues);
  return target;
}

export function buildConfig<T extends { customize(): void }>(
  ConfigClass: new () => T,
  env: EnvSource = process.env,
): T {
  const config = loadEnv(new ConfigClass(), env);
  config.customize();
  if ('PAGINATION' in config && config.PAGINATION instanceof PaginationConfigSection) {
    usePaginationSettings(config.PAGINATION);
    fillCountThresholds(config, config.PAGINATION.MAX_ITEMS);
  }
  return config;
}
