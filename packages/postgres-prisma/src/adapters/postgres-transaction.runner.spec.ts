import { DatabaseConstraintError, NotFoundError } from '@archinest/core';
import { Propagation } from '@nestjs-cls/transactional';
import type { ClsService } from 'nestjs-cls';
import { describe, expect, it } from 'vitest';
import { PostgresTransactionRunner } from './postgres-transaction.runner.js';

function build(active: boolean): { runner: PostgresTransactionRunner; propagations: unknown[]; clsRuns: number[] } {
  const propagations: unknown[] = [];
  const clsRuns: number[] = [];
  const host = {
    isTransactionActive: () => false,
    withTransaction: (propagation: unknown, work: () => Promise<unknown>) => {
      propagations.push(propagation);
      return work();
    },
  } as unknown as ConstructorParameters<typeof PostgresTransactionRunner>[0];
  const cls = {
    isActive: () => active,
    run: (fn: () => unknown) => {
      clsRuns.push(1);
      return fn();
    },
  } as unknown as ClsService;
  return { runner: new PostgresTransactionRunner(host, cls), propagations, clsRuns };
}

describe('PostgresTransactionRunner', () => {
  it('opens transactions at the configured level and lets a call ask for another', async () => {
    const calls: unknown[][] = [];
    const host = {
      isTransactionActive: () => false,
      withTransaction: (...args: unknown[]) => {
        calls.push(args.slice(1, -1));
        return (args.at(-1) as () => Promise<unknown>)();
      },
    } as unknown as ConstructorParameters<typeof PostgresTransactionRunner>[0];
    const runner = new PostgresTransactionRunner(host, { isActive: () => true } as unknown as ClsService, 'REPEATABLE READ');

    await runner.run(async () => 1);
    await runner.run(async () => 1, { isolationLevel: 'SERIALIZABLE' });

    expect(calls).toEqual([[{ isolationLevel: 'RepeatableRead' }], [{ isolationLevel: 'Serializable' }]]);
  });

  it('defaults to Required propagation and returns the result', async () => {
    const { runner, propagations } = build(true);

    const result = await runner.run(async () => 7);

    expect(result).toBe(7);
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

  it('maps Prisma errors that escape the unit of work and keeps the original as cause', async () => {
    const { runner } = build(true);
    const original = Object.assign(new Error('boom'), { name: 'PrismaClientKnownRequestError', code: 'P2002' });

    const failure = await runner
      .run(async () => {
        throw original;
      })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DatabaseConstraintError);
    expect((failure as DatabaseConstraintError).cause).toBe(original);
  });

  it('passes domain errors and unrelated errors through untouched', async () => {
    const { runner } = build(true);
    const domain = new NotFoundError();
    const plain = new Error('plain');

    await expect(runner.run(async () => Promise.reject(domain))).rejects.toBe(domain);
    await expect(runner.run(async () => Promise.reject(plain))).rejects.toBe(plain);
  });
});
