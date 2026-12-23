import { replyError } from '../../mocks/mock-store.js';

export type StreamId = [bigint, bigint];

const ID_PATTERN = /^(\d+)(?:-(\d+))?$/;

export function parseId(text: string, fallbackSequence = 0n): StreamId {
  const match = ID_PATTERN.exec(text);
  if (match === null) throw replyError('XADD', 'ERR Invalid stream ID specified as stream command argument');
  return [BigInt(match[1] as string), match[2] === undefined ? fallbackSequence : BigInt(match[2])];
}

export function compareIds(left: string, right: string): number {
  const [leftTime, leftSequence] = parseId(left);
  const [rightTime, rightSequence] = parseId(right);
  if (leftTime !== rightTime) return leftTime < rightTime ? -1 : 1;
  if (leftSequence === rightSequence) return 0;
  return leftSequence < rightSequence ? -1 : 1;
}

const MAX_SEQUENCE = 18446744073709551615n;

export function rangeBound(text: string, upper: boolean): { id: string; exclusive: boolean } {
  const exclusive = text.startsWith('(');
  const body = exclusive ? text.slice(1) : text;
  if (body === '-') return { id: '0-0', exclusive };
  if (body === '+') return { id: `${MAX_SEQUENCE}-${MAX_SEQUENCE}`, exclusive };
  const [time, sequence] = parseId(body, upper ? MAX_SEQUENCE : 0n);
  return { id: `${time}-${sequence}`, exclusive };
}

export function nextId(last: string, requested: string, now: number): string {
  const [lastTime, lastSequence] = parseId(last);
  if (requested === '*') {
    const time = BigInt(now);
    return time > lastTime ? `${time}-0` : `${lastTime}-${lastSequence + 1n}`;
  }
  const automatic = requested.endsWith('-*');
  const [time, sequence] = parseId(automatic ? requested.slice(0, -2) : requested);
  const resolved = automatic ? (time === lastTime ? lastSequence + 1n : 0n) : sequence;
  if (time === 0n && resolved === 0n) throw replyError('XADD', 'ERR The ID specified in XADD must be greater than 0-0');
  if (time < lastTime || (time === lastTime && resolved <= lastSequence)) {
    throw replyError('XADD', 'ERR The ID specified in XADD is equal or smaller than the target stream top item');
  }
  return `${time}-${resolved}`;
}
