import {
  CacheAuthenticationError,
  CacheError,
  CacheTimeoutError,
  CacheUnavailableError,
  CacheWrongTypeError,
} from '@archinest/core';

const UNAVAILABLE_REPLY_PREFIXES = new Set(['LOADING', 'READONLY', 'CLUSTERDOWN', 'TRYAGAIN', 'MASTERDOWN', 'NOREPLICAS']);
const AUTH_REPLY_PREFIXES = new Set(['NOAUTH', 'WRONGPASS', 'NOPERM']);
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'ENOENT',
]);
const UNAVAILABLE_NAMES = new Set(['MaxRetriesPerRequestError', 'ClusterAllFailedError']);
const CONNECTION_MESSAGES = [/connection is closed/i, /stream isn't writeable/i, /socket closed/i, /can't be connected/i];

interface RedisFailure {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  command?: { name?: unknown } | undefined;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function commandName(failure: RedisFailure): string | undefined {
  const name = failure.command?.name;
  return typeof name === 'string' ? name.toUpperCase() : undefined;
}

function unwrap(error: Error): Error {
  if (error instanceof AggregateError) {
    const inner = error.errors.find((candidate): candidate is Error => candidate instanceof Error);
    if (inner !== undefined) return inner;
  }
  return error;
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const source = unwrap(error);
  return source.message === '' ? (textOf((source as RedisFailure).code) || source.name) : source.message;
}

export function toCacheError(error: unknown): CacheError {
  if (error instanceof CacheError) return error;
  if (!(error instanceof Error)) {
    return new CacheError({ error: String(error) }, { cause: error });
  }
  const failure = unwrap(error) as RedisFailure;
  const message = textOf(failure.message);
  const name = textOf(failure.name);
  const code = textOf(failure.code);
  const command = commandName(failure);
  const details: Record<string, unknown> = { error: message };
  if (command !== undefined) details['command'] = command;
  if (code !== '') details['errorCode'] = code;
  const options = { cause: error };

  if (name === 'ReplyError') {
    const prefix = message.split(' ', 1)[0] ?? '';
    details['replyPrefix'] = prefix;
    if (prefix === 'WRONGTYPE') return new CacheWrongTypeError(details, options);
    if (AUTH_REPLY_PREFIXES.has(prefix)) return new CacheAuthenticationError(details, options);
    if (UNAVAILABLE_REPLY_PREFIXES.has(prefix)) return new CacheUnavailableError(details, options);
    return new CacheError(details, options);
  }
  if (/timed out/i.test(message) || code === 'ETIMEDOUT') return new CacheTimeoutError(details, options);
  if (
    UNAVAILABLE_NAMES.has(name) ||
    CONNECTION_CODES.has(code) ||
    CONNECTION_MESSAGES.some((pattern) => pattern.test(message))
  ) {
    return new CacheUnavailableError(details, options);
  }
  return new CacheError(details, options);
}

export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toCacheError(error);
  }
}
