import type { BaseError } from '../../models/errors/base.error.js';
import { fillMessage } from '../../models/errors/message-template.js';
import { LanguageType } from '../../models/types/language.type.js';
import { toPersianDigits } from '../utils/string/digits.js';

export type ErrorMessages = Pick<typeof BaseError, 'messageEn' | 'messageFa'>;

export function errorMessageFor(error: ErrorMessages, language: LanguageType): string {
  return fillMessage(language === LanguageType.Fa ? error.messageFa : error.messageEn);
}

export function localizeError(error: BaseError, language: LanguageType): string {
  if (language !== LanguageType.Fa) return error.message;
  return fillMessage((error.constructor as typeof BaseError).messageFa, error.details, toPersianDigits);
}
