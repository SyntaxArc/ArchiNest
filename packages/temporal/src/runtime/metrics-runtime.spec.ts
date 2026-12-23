import { Logger } from '@nestjs/common';
import { Runtime } from '@temporalio/worker';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TemporalRuntimeManager } from './metrics-runtime.js';

describe('TemporalRuntimeManager', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it('warns when metrics are turned off while the process already exports them', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const manager = new TemporalRuntimeManager(
      () => ({}) as Runtime,
      () => true,
    );

    expect(manager.getRuntime()).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    manager.getRuntime({ metricsEnabled: true });
    expect(manager.getRuntime()).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('has no effect'));
  });

  it('keeps a stopped metrics runtime from coming back for a caller without metrics', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    let alive = true;
    const forgotten: unknown[] = [];
    const installedWith: unknown[] = [];
    const manager = new TemporalRuntimeManager(
      (options) => {
        installedWith.push(options);
        return {} as Runtime;
      },
      () => alive,
      (options) => forgotten.push(options),
    );
    manager.getRuntime({ metricsEnabled: true });
    alive = false;
    manager.getRuntime();

    expect(forgotten).toEqual(installedWith);
    expect(warn).not.toHaveBeenCalled();
  });

  it('clears the options the SDK remembers from the stopped runtime', () => {
    let options: unknown;
    let alive = true;
    const manager = new TemporalRuntimeManager(
      (given) => {
        options = given;
        Reflect.set(Runtime, 'defaultOptions', given);
        return {} as Runtime;
      },
      () => alive,
    );
    manager.getRuntime({ metricsEnabled: true });
    expect(Reflect.get(Runtime, 'defaultOptions')).toBe(options);
    alive = false;
    manager.getRuntime();

    expect(Reflect.get(Runtime, 'defaultOptions')).toEqual({});
  });
});
