const PLACEHOLDER = /\{(\w+)\}/g;
const NAMED_VALUE = /:\s*\{\w+\}/g;

export function fillMessage(
  template: string,
  details: Readonly<Record<string, unknown>> = {},
  format: (value: string) => string = (value) => value,
): string {
  let isComplete = true;
  const filled = template.replace(PLACEHOLDER, (_match, name: string) => {
    const value = details[name];
    if ((typeof value === 'string' && value !== '') || typeof value === 'number') return format(String(value));
    isComplete = false;
    return '';
  });
  return isComplete ? filled : template.replace(NAMED_VALUE, '').replace(PLACEHOLDER, '');
}
