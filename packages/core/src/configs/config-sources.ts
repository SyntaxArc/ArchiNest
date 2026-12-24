import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { LanguageType } from '../models/types/language.type.js';
import { ConfigError } from './config-error.js';
import { flattenTree, parseObject } from './config-tree.js';
import type { ConfigNode, EnvSource } from './config-tree.js';

export interface ConfigSources {
  readonly env?: EnvSource;
  readonly envFile?: string | readonly string[] | false;
  readonly settingsFile?: string;
  readonly secretsDir?: string | readonly string[];
}

const DEFAULT_ENV_FILE = '.env';
const PACKAGE_JSON_KEY = 'archinest';
const PACKAGE_JSON_DEPTH = 3;
const REFERENCE = /\$\{(\w+)(?::-([^}]*))?\}/g;

function listOf(paths: string | readonly string[] | false | undefined): readonly string[] {
  if (paths === undefined || paths === false) return [];
  return typeof paths === 'string' ? [paths] : paths;
}

function readOptional(path: string): string | undefined {
  try {
    return readFileSync(resolve(path), 'utf8');
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw new ConfigError([`${path} cannot be read (${code ?? 'unknown error'})`]);
  }
}

function withoutEmpty(env: EnvSource): EnvSource {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ''));
}

function withoutLocale(env: EnvSource): EnvSource {
  const { LANGUAGE, ...rest } = env;
  const isSupported = (Object.values(LanguageType) as unknown[]).includes(LANGUAGE);
  return isSupported ? env : rest;
}

function expand(text: string, values: EnvSource, env: EnvSource, visited: readonly string[]): string {
  return text.replaceAll(REFERENCE, (_match, name: string, fallback?: string) => {
    const own = visited.includes(name) ? undefined : values[name];
    return own === undefined ? (env[name] ?? fallback ?? '') : expand(own, values, env, [...visited, name]);
  });
}

function readEnvFiles(paths: readonly string[], env: EnvSource): EnvSource {
  const values: EnvSource = Object.assign({}, ...paths.map((path) => parseEnv(readOptional(path) ?? '')));
  return withoutEmpty(
    Object.fromEntries(Object.entries(values).map(([name, text]) => [name, expand(text ?? '', values, env, [name])])),
  );
}

function readSettingsFile(config: object, path: string): EnvSource {
  const text = readOptional(path);
  if (text === undefined) return {};
  const tree = parseObject(text);
  if (tree === undefined) throw new ConfigError([`${path} must hold a JSON object`]);
  return Object.fromEntries(flattenTree(config, tree));
}

function readPackageJson(config: object): EnvSource {
  let directory = process.cwd();
  for (let depth = 0; depth <= PACKAGE_JSON_DEPTH; depth += 1) {
    const text = readOptional(join(directory, 'package.json'));
    if (text !== undefined) {
      const settings = parseObject(text)?.[PACKAGE_JSON_KEY];
      return typeof settings === 'object' && settings !== null ? Object.fromEntries(flattenTree(config, settings as ConfigNode)) : {};
    }
    directory = dirname(directory);
  }
  return {};
}

export function readSecretFiles(directories: ConfigSources['secretsDir']): EnvSource {
  const secrets: Record<string, string> = {};
  for (const directory of listOf(directories)) {
    if (statSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) continue;
    for (const name of readdirSync(directory)) {
      const path = resolve(directory, name);
      if (statSync(path, { throwIfNoEntry: false })?.isFile() === true) secrets[name] = (readOptional(path) ?? '').trim();
    }
  }
  return withoutEmpty(secrets);
}

export function readSettings(config: object, sources: ConfigSources): EnvSource {
  const isIsolated = sources.env !== undefined;
  const env = withoutEmpty(sources.env ?? withoutLocale(process.env));
  return {
    ...readEnvFiles(listOf(sources.envFile ?? (isIsolated ? false : DEFAULT_ENV_FILE)), env),
    ...env,
    ...(sources.settingsFile === undefined ? {} : readSettingsFile(config, sources.settingsFile)),
    ...(isIsolated ? {} : readPackageJson(config)),
  };
}
