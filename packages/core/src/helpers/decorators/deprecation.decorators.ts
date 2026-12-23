import { DeprecationError } from '../../models/errors/system.errors.js';
import { LanguageType } from '../../models/types/language.type.js';
import { errorMessageFor } from '../errors/localization.js';
import { copyMetadata } from './metadata.js';

const METHOD_WARNING = 'This method is deprecated and will be removed in a future version.';
const CLASS_WARNING = 'This class is deprecated and will be removed in a future version.';

type AnyClass = abstract new (...args: never[]) => object;

export interface DeprecationErrorOptions {
  operation?: string;
  lang?: LanguageType;
}

function warn(message: string): void {
  process.emitWarning(message, 'DeprecationWarning');
}

function deprecationError(operation: string, language: LanguageType): DeprecationError {
  const message = errorMessageFor(DeprecationError.code, language, DeprecationError.defaultMessage);
  return new DeprecationError({ deprecatedFeature: operation }, { message });
}

export function MethodDeprecationWarning(message: string = METHOD_WARNING): MethodDecorator {
  return (_target, _propertyKey, descriptor) => {
    const original = descriptor.value as unknown as (this: unknown, ...args: unknown[]) => unknown;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      warn(message);
      return original.apply(this, args);
    };
    descriptor.value = copyMetadata(original, wrapped) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}

export function MethodDeprecationError(options: DeprecationErrorOptions = {}): MethodDecorator {
  const { operation, lang = LanguageType.En } = options;
  return (_target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown as object;
    const wrapped = function (): never {
      throw deprecationError(operation ?? String(propertyKey), lang);
    };
    descriptor.value = copyMetadata(original, wrapped) as unknown as NonNullable<typeof descriptor.value>;
    return descriptor;
  };
}

export function ClassDeprecationWarning(message: string = CLASS_WARNING): <T extends AnyClass>(target: T) => T {
  return <T extends AnyClass>(target: T): T =>
    copyMetadata(
      target,
      new Proxy(target, {
        construct(constructor, args, newTarget): object {
          warn(message);
          return Reflect.construct(constructor, args, newTarget) as object;
        },
      }),
    );
}

export function ClassDeprecationError(options: DeprecationErrorOptions = {}): <T extends AnyClass>(target: T) => T {
  const { operation, lang = LanguageType.Fa } = options;
  return <T extends AnyClass>(target: T): T =>
    copyMetadata(
      target,
      new Proxy(target, {
        construct(): never {
          throw deprecationError(operation ?? target.name, lang);
        },
      }),
    );
}
