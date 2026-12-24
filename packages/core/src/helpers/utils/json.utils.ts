export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, nested: unknown) => {
    if (typeof nested === 'bigint') return `${nested}n`;
    if (nested instanceof Map) return Object.fromEntries([...nested].sort(([a], [b]) => String(a).localeCompare(String(b))));
    if (typeof nested === 'number' && !Number.isFinite(nested)) return String(nested);
    if (nested instanceof Set) return Array.from(nested, stableStringify).sort();
    if (nested !== null && typeof nested === 'object' && !Array.isArray(nested) && !(nested instanceof Date)) {
      const record = nested as Record<string, unknown>;
      return Object.fromEntries(Object.keys(record).sort().map((name) => [name, record[name]]));
    }
    return nested;
  });
}
