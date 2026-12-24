import { captureException, errorMessageFor, LanguageType, localizeError, resolveError, runtimeSettings } from '@archinest/core';
import type { BaseError, ResolveErrorOptions } from '@archinest/core';
import { Metadata, status } from '@grpc/grpc-js';

export interface GrpcStatusError {
  code: status;
  message: string;
  details: string;
  metadata?: Metadata;
}

export const ADDITIONAL_DATA_KEY = 'additional_data';

const MAX_TRAILING_METADATA_BYTES = 4096;
const TRUNCATED = JSON.stringify({ truncated: true });

export function grpcStatusCode(code: number): status {
  return Object.values(status).includes(code) ? (code as status) : status.INTERNAL;
}

function jsonSafe(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint' || typeof value === 'symbol') return value.toString();
  if (value instanceof Map) return Object.fromEntries(value);
  if (value instanceof Set) return [...value];
  return value;
}

export function encodeAdditionalData(data: Readonly<Record<string, unknown>>): string {
  let encoded: string;
  try {
    encoded = JSON.stringify(data, jsonSafe);
  } catch {
    return TRUNCATED;
  }
  const ascii = encoded.replace(/[^ -~]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return ascii.length > MAX_TRAILING_METADATA_BYTES ? TRUNCATED : ascii;
}

export function configuredLanguage(): LanguageType {
  return runtimeSettings()?.LANGUAGE ?? LanguageType.En;
}

export function toGrpcStatusError(error: BaseError, language: LanguageType = configuredLanguage()): GrpcStatusError {
  const isInternal = error.httpStatus >= 500;
  const fallback = (error.constructor as typeof BaseError).defaultMessage;
  const message = isInternal ? errorMessageFor(error.code, language, fallback) : localizeError(error, language);
  const result: GrpcStatusError = { code: grpcStatusCode(error.grpcStatus), message, details: message };
  if (result.code !== status.INTERNAL && result.code !== status.UNKNOWN && error.details !== undefined && Object.keys(error.details).length > 0) {
    result.metadata = new Metadata();
    result.metadata.set(ADDITIONAL_DATA_KEY, encodeAdditionalData(error.details));
  }
  return result;
}

export interface MapGrpcErrorOptions extends ResolveErrorOptions {
  language?: LanguageType;
  capture?: boolean;
}

export function mapGrpcError(error: unknown, options: MapGrpcErrorOptions = {}): GrpcStatusError {
  if (options.capture !== false) captureException(error);
  return toGrpcStatusError(resolveError(error, options), options.language);
}
