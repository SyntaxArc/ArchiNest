const MAX_DEPTH = 6;

export function describeFailure(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < MAX_DEPTH && current instanceof Error; depth += 1) {
    parts.push(`${current.name}: ${current.message}`);
    current = current instanceof AggregateError ? current.errors[0] : current.cause;
  }
  return parts.join(' <- ');
}
