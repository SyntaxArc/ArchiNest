import { copyMetadata } from './metadata.js';

type AnyClass = abstract new (...args: never[]) => object;

interface Keyed {
  singletonKey?: (...args: unknown[]) => unknown;
}

const DECORATED = new WeakSet<object>();
const NO_KEY = Symbol('singleton');

export function Singleton(): <T extends AnyClass>(target: T) => T {
  return <T extends AnyClass>(target: T): T => {
    const instances = new WeakMap<object, Map<unknown, object>>();
    const proxy: T = new Proxy(target, {
      construct(constructor, args, newTarget): object {
        if (newTarget !== proxy && DECORATED.has(newTarget)) {
          return Reflect.construct(constructor, args, newTarget) as object;
        }
        const keyOf = (newTarget as unknown as Keyed).singletonKey;
        const key = keyOf === undefined ? NO_KEY : keyOf.apply(newTarget, args);
        const known = instances.get(newTarget) ?? new Map<unknown, object>();
        instances.set(newTarget, known);
        const existing = known.get(key);
        if (existing !== undefined) return existing;
        const created = Reflect.construct(constructor, args, newTarget) as object;
        known.set(key, created);
        return created;
      },
    });
    DECORATED.add(proxy);
    return copyMetadata(target, proxy);
  };
}
