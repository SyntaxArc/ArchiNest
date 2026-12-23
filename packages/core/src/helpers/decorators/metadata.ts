import 'reflect-metadata';

export function copyMetadata<T extends object>(source: object, target: T): T {
  for (const key of ['name', 'length'] as const) {
    Object.defineProperty(target, key, { value: (source as Record<typeof key, unknown>)[key], configurable: true });
  }
  for (const key of Reflect.getMetadataKeys(source)) {
    Reflect.defineMetadata(key, Reflect.getMetadata(key, source), target);
  }
  return target;
}
