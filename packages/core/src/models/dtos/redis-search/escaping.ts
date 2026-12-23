const SPECIAL_CHARACTERS = /([,.<>{}[\]"':;!@#$%^&*()\-+=~|/\\?\s])/g;

export const SEARCH_IDENTIFIER_PATTERN = /^@?[A-Za-z_$][A-Za-z0-9_.$-]*$/;
export const SEARCH_IDENTIFIER_MAX_LENGTH = 256;

export function escapeText(value: string): string {
  return value.replace(SPECIAL_CHARACTERS, '\\$1');
}

export function escapeTag(value: string): string {
  return escapeText(value);
}

export function quotePhrase(value: string): string {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}
