import { describe, expect, it } from 'vitest';
import { NotFoundError } from './resource.errors.js';
import { InvalidArgumentError, InvalidPhoneNumberError } from './validation.errors.js';
import { fillMessage } from './message-template.js';

describe('error messages', () => {
  it('names the offending value', () => {
    expect(new NotFoundError({ resourceType: 'user' }).message).toBe('Requested resource not found: user');
    expect(new InvalidPhoneNumberError({ phoneNumber: '0912' }).message).toBe('Invalid Iranian phone number: 0912');
  });

  it('leaves the value out when it is unknown', () => {
    expect(new NotFoundError().message).toBe('Requested resource not found');
    expect(new InvalidArgumentError({ violations: ['a'] }).message).toBe('Invalid argument provided');
  });

  it('keeps a message that was given', () => {
    expect(new NotFoundError({ resourceType: 'user' }, { message: 'No such {resourceType}' }).message).toBe('No such {resourceType}');
  });

  it('formats the values', () => {
    expect(fillMessage('{a} of {b}', { a: 1, b: 'x' }, (value) => `<${value}>`)).toBe('<1> of <x>');
  });
});
