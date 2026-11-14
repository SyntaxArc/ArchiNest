import { describe, expect, it } from 'vitest';
import { parseLogCall } from './log-call.js';

describe('parseLogCall', () => {
  it('treats a trailing string after the message as the Nest context', () => {
    expect(parseLogCall('log', 'started', ['AppModule'])).toEqual({
      message: 'started',
      context: 'AppModule',
      attributes: {},
      error: undefined,
    });
  });

  it('does not take the only argument as a context', () => {
    expect(parseLogCall('log', 'plain', [])).toMatchObject({ message: 'plain', context: undefined });
  });

  it('merges object arguments into attributes', () => {
    const parsed = parseLogCall('warn', 'slow', [{ ms: 900 }, { route: '/x' }, 'Http']);

    expect(parsed.attributes).toEqual({ ms: 900, route: '/x' });
    expect(parsed.context).toBe('Http');
  });

  it('accepts an object as the message and pulls the text out of it', () => {
    expect(parseLogCall('log', { message: 'created', id: 7 }, ['Users'])).toMatchObject({
      message: 'created',
      attributes: { id: 7 },
      context: 'Users',
    });
    expect(parseLogCall('log', { msg: 'hi' }, []).message).toBe('hi');
    expect(parseLogCall('log', { id: 1 }, [])).toMatchObject({ message: '', attributes: { id: 1 } });
  });

  it('keeps an Error as the error and uses its message', () => {
    const failure = new Error('boom');

    const parsed = parseLogCall('error', failure, ['Worker']);

    expect(parsed.error).toBe(failure);
    expect(parsed.message).toBe('boom');
    expect(parsed.context).toBe('Worker');
  });

  it('splits error(message, stack, context) like Nest', () => {
    const stack = 'Error: x\n    at foo (a.js:1:1)';

    const parsed = parseLogCall('error', 'failed', [stack, 'Svc']);

    expect(parsed.context).toBe('Svc');
    expect(parsed.attributes['stack']).toBe(stack);
  });

  it('tells a lone stack from a lone context in error(message, string)', () => {
    expect(parseLogCall('error', 'failed', ['Svc']).context).toBe('Svc');
    const lone = parseLogCall('error', 'failed', ['Error: x\n    at foo (a.js:1:1)']);
    expect(lone.context).toBeUndefined();
    expect(lone.attributes['stack']).toContain('at foo');
  });

  it('appends scalar extras to the message', () => {
    expect(parseLogCall('log', 'count', [3, 'Ctx']).message).toBe('count 3');
    expect(parseLogCall('log', 42, []).message).toBe('42');
  });
});
