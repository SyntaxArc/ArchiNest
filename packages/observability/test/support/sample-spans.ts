import type { Tracer } from '@opentelemetry/api';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ATTRIBUTE_LENGTH = 40;

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function recordSampleSpans(tracer: Tracer, count: number, attributes: number, stackTraceLength = 0): void {
  const random = seeded(1);
  const text = (length: number): string =>
    Array.from({ length }, () => ALPHABET[Math.floor(random() * ALPHABET.length)]).join('');
  const stackTrace = (): string => {
    const frames: string[] = [];
    for (let length = 0; length < stackTraceLength; length += frames.at(-1)!.length + 1) {
      frames.push(`    at ${text(12)} (/app/${text(12)}.js:${1 + Math.floor(random() * 900)}:7)`);
    }
    return frames.join('\n').slice(0, stackTraceLength);
  };
  for (let index = 0; index < count; index += 1) {
    const span = tracer.startSpan(`operation-${index % 7}`);
    for (let number = 0; number < attributes; number += 1) span.setAttribute(`app.attribute.${number}`, text(ATTRIBUTE_LENGTH));
    if (stackTraceLength > 0) {
      span.addEvent('exception', { 'exception.type': 'TypeError', 'exception.stacktrace': stackTrace() });
    }
    span.end();
  }
}
