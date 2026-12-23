const DEFAULT_COUNT_THRESHOLD = 10000;

const unset = new WeakMap<object, (value: number) => void>();

export function trackCountThreshold(section: object): void {
  let value = DEFAULT_COUNT_THRESHOLD;
  unset.set(section, (fallback) => {
    value = fallback;
  });
  Object.defineProperty(section, 'COUNT_THRESHOLD', {
    get: () => value,
    set: (next: number) => {
      value = next;
      unset.delete(section);
    },
    enumerable: true,
    configurable: true,
  });
}

export function fillCountThresholds(config: object, fallback: number): void {
  for (const section of Object.values(config)) {
    if (typeof section === 'object' && section !== null) unset.get(section)?.(fallback);
  }
}
