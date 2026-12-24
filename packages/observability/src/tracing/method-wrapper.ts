export const ORIGINAL_METHOD = Symbol('archinest.observability.original');

export type MethodAround = (invoke: () => unknown, self: unknown, args: unknown[]) => unknown;

export function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

export function settle(
  result: unknown,
  onSuccess: () => void,
  onFailure: (error: unknown) => void,
): unknown {
  if (isPromiseLike(result)) {
    return result.then(
      (value) => {
        onSuccess();
        return value;
      },
      (error: unknown) => {
        onFailure(error);
        throw error;
      },
    );
  }
  onSuccess();
  return result;
}

export function copyMetadata(from: object, to: object): void {
  for (const key of Reflect.getMetadataKeys(from)) {
    Reflect.defineMetadata(key, Reflect.getMetadata(key, from), to);
  }
}

export function wrapFunction<F>(original: F, wrapper: string, around: MethodAround): F {
  if (typeof original !== 'function') {
    throw new TypeError(`${wrapper} can only wrap functions`);
  }
  const wrapped = function (this: unknown, ...args: unknown[]): unknown {
    return around(() => original.apply(this, args), this, args);
  };
  Object.defineProperty(wrapped, 'name', { value: original.name });
  Object.defineProperty(wrapped, ORIGINAL_METHOD, { value: (original as unknown as Record<symbol, unknown>)[ORIGINAL_METHOD] ?? original });
  copyMetadata(original, wrapped);
  return wrapped as F;
}

export function wrapMethod(descriptor: PropertyDescriptor, decorator: string, around: MethodAround): void {
  descriptor.value = wrapFunction(descriptor.value as unknown, decorator, around);
}

export function parameterNames(fn: (...args: never[]) => unknown): string[] {
  const base = ((fn as unknown as Record<symbol, unknown>)[ORIGINAL_METHOD] ?? fn) as (...args: never[]) => unknown;
  const source = Function.prototype.toString.call(base);
  const open = source.indexOf('(');
  if (open === -1) return [];
  let depth = 0;
  let end = -1;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '(') depth += 1;
    if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }
  if (end === -1) return [];
  const names: string[] = [];
  let level = 0;
  let current = '';
  for (const char of source.slice(open + 1, end)) {
    if ('([{'.includes(char)) level += 1;
    if (')]}'.includes(char)) level -= 1;
    if (char === ',' && level === 0) {
      names.push(current);
      current = '';
    } else current += char;
  }
  if (current.trim() !== '') names.push(current);
  return names.map((entry) => {
    const trimmed = entry.trim().replace(/^\.\.\./, '');
    const match = /^[A-Za-z_$][\w$]*/.exec(trimmed);
    return match === null ? '' : match[0];
  });
}
