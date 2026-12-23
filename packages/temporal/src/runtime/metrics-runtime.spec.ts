import type { Runtime } from '@temporalio/worker';
import { describe, expect, it } from 'vitest';
import { TemporalRuntimeManager } from './metrics-runtime.js';

describe('TemporalRuntimeManager', () => {
  it('installs a new runtime once the SDK has shut the previous one down', () => {
    let alive = true;
    const manager = new TemporalRuntimeManager(
      () => ({}) as Runtime,
      () => alive,
    );
    const first = manager.getRuntime({ metricsEnabled: true });

    expect(manager.getRuntime({ metricsEnabled: true })).toBe(first);
    alive = false;
    expect(manager.getRuntime({ metricsEnabled: true })).not.toBe(first);
  });
});
