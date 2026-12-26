import { HttpStatus } from '@nestjs/common';
import { errorMessageFor, localizeError } from '../helpers/errors/localization.js';
import type { BaseError } from '../models/errors/base.error.js';
import { InternalError } from '../models/errors/system.errors.js';
import { runtimeSettings } from '../models/runtime-settings.js';
import { LanguageType } from '../models/types/language.type.js';

export interface ErrorResponseBody {
  statusCode: number;
  code: string;
  message: string;
  details?: Readonly<Record<string, unknown>>;
}

export type LanguageResolver = (request: unknown) => LanguageType;

export interface ExceptionFilterOptions {
  language?: LanguageType | LanguageResolver;
  capture?: boolean;
}

export const EXCEPTION_FILTER_OPTIONS = Symbol('EXCEPTION_FILTER_OPTIONS');

function internalMessage(language: LanguageType): string {
  return language === LanguageType.Fa ? errorMessageFor(InternalError, language) : 'Internal server error';
}

export function toErrorBody(error: BaseError, language: LanguageType = LanguageType.En): ErrorResponseBody {
  const isInternal = error.httpStatus >= HttpStatus.INTERNAL_SERVER_ERROR;
  const body: ErrorResponseBody = {
    statusCode: error.httpStatus,
    code: error.code,
    message: isInternal ? internalMessage(language) : localizeError(error, language),
  };
  if (!isInternal && error.details !== undefined) body.details = error.details;
  return body;
}

export function resolveLanguage(options: ExceptionFilterOptions, request: unknown): LanguageType {
  const { language = runtimeSettings()?.LANGUAGE ?? LanguageType.En } = options;
  return typeof language === 'function' ? language(request) : language;
}
