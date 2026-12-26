import type { RedisConfigSection } from '@archinest/core';
import type { Constructor } from '../internal/mixin.js';
import type { MockStore } from './mock-store.js';

export class MockBase {
  constructor(
    protected readonly store: MockStore,
    readonly config: RedisConfigSection,
  ) {}
}

export type MockHost = Constructor<MockBase>;
