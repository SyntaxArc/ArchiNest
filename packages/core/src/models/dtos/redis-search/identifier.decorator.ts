import { Matches, MaxLength } from 'class-validator';
import type { ValidationOptions } from 'class-validator';
import { SEARCH_IDENTIFIER_MAX_LENGTH, SEARCH_IDENTIFIER_PATTERN } from './escaping.js';

export function IsSearchIdentifier(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) => {
    Matches(SEARCH_IDENTIFIER_PATTERN, options)(target, propertyKey);
    MaxLength(SEARCH_IDENTIFIER_MAX_LENGTH, options)(target, propertyKey);
  };
}
