import { ENV_DELIMITER } from './env-loader.js';
import { isOptionalStringList } from './sections/section-fields.js';

function isSection(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function textOf(value: unknown): string {
  if (Array.isArray(value)) return value.join(',');
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

function linesOf(section: object, prefix: string): string[] {
  return Object.getOwnPropertyNames(section).flatMap((key) => {
    const value = (section as Record<string, unknown>)[key];
    const name = `${prefix}${key}`;
    if (typeof value === 'function') return [];
    if (isSection(value)) return linesOf(value, `${name}${ENV_DELIMITER}`);
    if (!Object.prototype.propertyIsEnumerable.call(section, key)) return [`${name}=`];
    if (value === undefined && isOptionalStringList(section, key)) return [`# ${name}=`];
    return [`${name}=${textOf(value)}`];
  });
}

export function configTemplate(ConfigClass: new () => object): string {
  const config = new ConfigClass() as Record<string, unknown>;
  const lines = Object.entries(config).flatMap(([name, section]) =>
    isSection(section) ? linesOf(section, `${name}${ENV_DELIMITER}`) : [],
  );
  return `${lines.join('\n')}\n`;
}
