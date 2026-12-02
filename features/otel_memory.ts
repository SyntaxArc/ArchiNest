import { Writable } from 'node:stream';
import { InMemoryTelemetry } from '@archinest/observability/testing';
import type { OtelConfigSection } from '@archinest/core';
import type { ScenarioContext } from './scenario_context.js';

export interface Capture {
  stream: Writable;
  lines(): Array<Record<string, unknown>>;
}

export function createCapture(): Capture {
  const written: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      written.push(String(chunk));
      callback();
    },
  });
  return {
    stream,
    lines: () => written.flatMap((chunk) => chunk.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>)),
  };
}

export function startMemory(world: ScenarioContext, overrides: Partial<OtelConfigSection> = {}): InMemoryTelemetry {
  const existing = world.get<InMemoryTelemetry>('memory-telemetry');
  if (existing !== undefined) return existing;
  const telemetry = new InMemoryTelemetry({ INSTRUMENTATIONS: [], ...overrides });
  telemetry.start();
  world.store('memory-telemetry', telemetry);
  world.onCleanup(() => telemetry.stop());
  return telemetry;
}

export function memory(world: ScenarioContext): InMemoryTelemetry {
  return world.require<InMemoryTelemetry>('memory-telemetry');
}

export function pathValue(record: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => (current as Record<string, unknown> | undefined)?.[key], record);
}
