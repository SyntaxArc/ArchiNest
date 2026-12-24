import { DatabaseConstraintError, InternalError } from '@archinest/core';
import { Propagation } from '@nestjs-cls/transactional';
import type { ClsService } from 'nestjs-cls';
import { QueryFailedError } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { TypeOrmTransactionRunner } from './typeorm-transaction.runner.js';

function build(active: boolean): { runner: TypeOrmTransactionRunner; propagations: unknown[]; clsRuns: number[] } {
  const propagations: unknown[] = [];
  const clsRuns: number[] = [];
  const host = {
    isTransactionActive: () => false,
    withTransaction: (propagation: unknown, work: () => Promise<unknown>) => {
      propagations.push(propagation);
      return work();
    },
  } as unknown as ConstructorParameters<typeof TypeOrmTransactionRunner>[0];
  const cls = {
    isActive: () => active,
    run: (fn: () => unknown) => {
      clsRuns.push(1);
      return fn();
    },
  } as unknown as ClsService;
  return { runner: new TypeOrmTransactionRunner(host, cls), propagations, clsRuns };
}

describe('TypeOrmTransactionRunner', () => {
  it('asks the driver for an isolation level only when the caller gave one', async () => {
    const calls: unknown[][] = [];
    const host = {
      isTransactionActive: () => false,
      withTransaction: (...args: unknown[]) => {
        calls.push(args.slice(0, -1));
        return (args.at(-1) as () => Promise<unknown>)();
      },
    } as unknown as ConstructorParameters<typeof TypeOrmTransactionRunner>[0];
    const runner = new TypeOrmTransactionRunner(host, { isActive: () => true } as unknown as ClsService);

    await runner.run(async () => 1);
    await runner.run(async () => 1, { isolationLevel: 'SERIALIZABLE' });

    expect(calls).toEqual([[Propagation.Required], [Propagation.Required, { isolationLevel: 'SERIALIZABLE' }]]);
  });

  it('defaults to Required propagation and returns the result', async () => {
    const { runner, propagations } = build(true);

    expect(await runner.run(async () => 7)).toBe(7);
    expect(propagations).toEqual([Propagation.Required]);
  });

  it.each([
    ['required', Propagation.Required],
    ['requires-new', Propagation.RequiresNew],
    ['not-supported', Propagation.NotSupported],
    ['mandatory', Propagation.Mandatory],
    ['never', Propagation.Never],
    ['supports', Propagation.Supports],
    ['nested', Propagation.Nested],
  ] as const)('maps %s to the matching propagation', async (name, expected) => {
    const { runner, propagations } = build(true);

    await runner.run(async () => undefined, { propagation: name });

    expect(propagations).toEqual([expected]);
  });

  it('opens a context when none is active', async () => {
    const { runner, clsRuns } = build(false);

    await runner.run(async () => undefined);

    expect(clsRuns).toHaveLength(1);
  });

  it('reuses the active context', async () => {
    const { runner, clsRuns } = build(true);

    await runner.run(async () => undefined);

    expect(clsRuns).toHaveLength(0);
  });

  it('maps driver errors escaping the unit of work', async () => {
    const { runner } = build(true);
    const driver = Object.assign(new Error('dup'), { code: '23505' });

    const failure = await runner
      .run(async () => {
        throw new QueryFailedError('INSERT', [], driver);
      })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DatabaseConstraintError);
  });

  it('maps errors raised at commit time', async () => {
    const host = {
      isTransactionActive: () => false,
      withTransaction: async () => {
        throw Object.assign(new Error('deferred'), { code: '23503', severity: 'ERROR' });
      },
    } as unknown as ConstructorParameters<typeof TypeOrmTransactionRunner>[0];
    const cls = { isActive: () => true } as unknown as ClsService;

    const failure = await new TypeOrmTransactionRunner(host, cls).run(async () => 1).catch((error: unknown) => error);

    expect((failure as Error).name).toBe('DatabaseConstraintError');
  });

  it('does not touch domain or unrelated errors', async () => {
    const { runner } = build(true);
    const domain = new InternalError();
    const plain = new Error('boom');

    await expect(runner.run(async () => Promise.reject(domain))).rejects.toBe(domain);
    await expect(runner.run(async () => Promise.reject(plain))).rejects.toBe(plain);
  });
});
