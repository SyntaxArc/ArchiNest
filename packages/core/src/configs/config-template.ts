import { ENV_DELIMITER, isRecord } from './config-tree.js';

function isSection(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date) && !isRecord(value);
}

function textOf(value: unknown): string {
  if (Array.isArray(value)) return value.join(',');
  if (isRecord(value)) return Object.keys(value).length === 0 ? '' : JSON.stringify(value);
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

function quoted(text: string): string {
  return /[#'"`$\\]|^\s|\s$/.test(text) ? `'${text}'` : text;
}

function linesOf(section: object, prefix: string): string[] {
  return Object.getOwnPropertyNames(section).flatMap((key) => {
    const value = (section as Record<string, unknown>)[key];
    const name = `${prefix}${key}`;
    if (typeof value === 'function') return [];
    if (isSection(value)) return linesOf(value, `${name}${ENV_DELIMITER}`);
    if (!Object.prototype.propertyIsEnumerable.call(section, key)) return [`${name}=`];
    return [`${name}=${quoted(textOf(value))}`];
  });
}

export function configTemplate(ConfigClass: new () => object): string {
  return `${linesOf(new ConfigClass(), '').join('\n')}\n`;
}
