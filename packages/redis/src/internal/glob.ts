function escapeRegExp(character: string): string {
  return character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function classBody(pattern: string, start: number): { source: string; next: number } | undefined {
  let index = start + 1;
  let negate = false;
  if (pattern[index] === '^') {
    negate = true;
    index += 1;
  }
  let body = '';
  while (index < pattern.length && pattern[index] !== ']') {
    const character = pattern[index] as string;
    if (character === '\\' && index + 1 < pattern.length) {
      body += escapeRegExp(pattern[index + 1] as string);
      index += 2;
    } else {
      body += character === '-' ? '-' : escapeRegExp(character);
      index += 1;
    }
  }
  if (index >= pattern.length) return undefined;
  return { source: `[${negate ? '^' : ''}${body}]`, next: index + 1 };
}

export function globToRegExp(pattern: string): RegExp {
  let source = '';
  let index = 0;
  while (index < pattern.length) {
    const character = pattern[index] as string;
    if (character === '*') {
      source += '[\\s\\S]*';
      index += 1;
    } else if (character === '?') {
      source += '[\\s\\S]';
      index += 1;
    } else if (character === '[') {
      const parsed = classBody(pattern, index);
      if (parsed === undefined) {
        source += '\\[';
        index += 1;
      } else {
        source += parsed.source;
        index = parsed.next;
      }
    } else if (character === '\\' && index + 1 < pattern.length) {
      source += escapeRegExp(pattern[index + 1] as string);
      index += 2;
    } else {
      source += escapeRegExp(character);
      index += 1;
    }
  }
  return new RegExp(`^${source}$`, 'u');
}

export function globMatcher(pattern: string): (value: string) => boolean {
  const expression = globToRegExp(pattern);
  return (value) => expression.test(value);
}
