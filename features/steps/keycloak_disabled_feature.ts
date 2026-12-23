import assert from 'node:assert/strict';
import { KeycloakInternalError } from '@archinest/core';

export async function expectValueOrDisabled<T>(operation: () => Promise<T>): Promise<T | undefined> {
  try {
    const value = await operation();
    assert.notEqual(value, undefined);
    return value;
  } catch (error) {
    if (error instanceof KeycloakInternalError && error.details?.['status'] === 501) return undefined;
    throw error;
  }
}
