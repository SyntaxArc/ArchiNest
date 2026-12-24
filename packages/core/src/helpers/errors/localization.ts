import type { BaseError } from '../../models/errors/base.error.js';
import { fillMessage } from '../../models/errors/message-template.js';
import { LanguageType } from '../../models/types/language.type.js';
import { toPersianDigits } from '../utils/string/digits.js';
import { PERSIAN_ERROR_MESSAGES } from './messages.js';

export function errorMessageFor(code: string, language: LanguageType, fallback: string): string {
  const template = language === LanguageType.Fa ? PERSIAN_ERROR_MESSAGES[code] : undefined;
  return fillMessage(template ?? fallback);
}

export function localizeError(error: BaseError, language: LanguageType): string {
  if (language !== LanguageType.Fa) return error.message;
  const template =
    PERSIAN_ERROR_MESSAGES[error.code] ?? PERSIAN_ERROR_MESSAGES[(error.constructor as typeof BaseError).code];
  return template === undefined ? error.message : fillMessage(template, error.details, toPersianDigits);
}
