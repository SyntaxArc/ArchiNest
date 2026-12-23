import type { BaseError } from '../../models/errors/base.error.js';
import { LanguageType } from '../../models/types/language.type.js';
import { toPersianDigits } from '../utils/string/digits.js';
import { PERSIAN_ERROR_MESSAGES } from './messages.js';

const PLACEHOLDER = /\{(\w+)\}/g;

function fill(template: string, details: Readonly<Record<string, unknown>>): string {
  let missing = false;
  const filled = template.replace(PLACEHOLDER, (_match, name: string) => {
    const value = details[name];
    if (typeof value === 'string' || typeof value === 'number') return toPersianDigits(String(value));
    missing = true;
    return '';
  });
  return missing ? template.replace(/:\s*\{\w+\}/g, '').replace(PLACEHOLDER, '') : filled;
}

export function errorMessageFor(code: string, language: LanguageType, fallback: string): string {
  if (language !== LanguageType.Fa) return fallback;
  const template = PERSIAN_ERROR_MESSAGES[code];
  return template === undefined ? fallback : fill(template, {});
}

export function localizeError(error: BaseError, language: LanguageType): string {
  if (language !== LanguageType.Fa) return error.message;
  const template =
    PERSIAN_ERROR_MESSAGES[error.code] ?? PERSIAN_ERROR_MESSAGES[(error.constructor as typeof BaseError).code];
  return template === undefined ? error.message : fill(template, error.details ?? {});
}
