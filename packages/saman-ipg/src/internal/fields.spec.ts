import { InternalError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { integerField } from './fields.js';

describe('gateway reply fields', () => {
  it('reads integers sent as numbers or as text', () => {
    expect(integerField({ status: 1 }, 'status')).toBe(1);
    expect(integerField({ status: '-2' }, 'status')).toBe(-2);
    expect(integerField({}, 'status')).toBeUndefined();
  });

  it.each(['1.5', '', 'ok', true])('refuses %j', (value) => {
    expect(() => integerField({ status: value }, 'status')).toThrow(InternalError);
  });
});
