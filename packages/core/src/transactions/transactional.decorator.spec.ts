import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { TRANSACTION_RUNNER_PROPERTY, Transactional } from './transactional.decorator.js';
import { TransactionRunner, getTransactionRunnerToken } from './transaction-runner.js';
import type { TransactionOptions } from './transaction-runner.js';

class FakeRunner extends TransactionRunner {
  depth = 0;
  opened = 0;
  readonly seen: (TransactionOptions | undefined)[] = [];
  readonly events: string[] = [];

  async run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T> {
    this.seen.push(options);
    if (this.depth > 0) return work();
    this.depth += 1;
    this.opened += 1;
    this.events.push('begin');
    try {
      const result = await work();
      this.events.push('commit');
      return result;
    } catch (error) {
      this.events.push('rollback');
      throw error;
    } finally {
      this.depth -= 1;
    }
  }
}

@Injectable()
class Inner {
  @Transactional()
  async add(value: number): Promise<number> {
    return value + 1;
  }
}

@Injectable()
class Outer {
  constructor(private readonly inner: Inner) {}

  @Transactional({ propagation: 'requires-new' })
  async compute(value: number, fail = false): Promise<number> {
    const result = await this.inner.add(value);
    if (fail) throw new Error('boom');
    return result * 2;
  }

  plain(): string {
    return 'plain';
  }
}

function attach<T extends object>(target: T, runner: TransactionRunner): T {
  (target as Record<string, unknown>)[TRANSACTION_RUNNER_PROPERTY] = runner;
  return target;
}

describe('@Transactional()', () => {
  it('runs the method inside the runner and passes arguments and result through', async () => {
    const runner = new FakeRunner();
    const inner = attach(new Inner(), runner);

    const result = await inner.add(41);

    expect(result).toBe(42);
    expect(runner.events).toEqual(['begin', 'commit']);
  });

  it('forwards the options given to the decorator', async () => {
    const runner = new FakeRunner();
    const outer = attach(new Outer(attach(new Inner(), runner)), runner);

    await outer.compute(1);

    expect(runner.seen).toEqual([{ propagation: 'requires-new' }, undefined]);
  });

  it('lets a nested call reuse the open unit of work', async () => {
    const runner = new FakeRunner();
    const outer = attach(new Outer(attach(new Inner(), runner)), runner);

    const result = await outer.compute(3);

    expect(result).toBe(8);
    expect(runner.opened).toBe(1);
    expect(runner.events).toEqual(['begin', 'commit']);
  });

  it('rolls back and rethrows when the method fails', async () => {
    const runner = new FakeRunner();
    const outer = attach(new Outer(attach(new Inner(), runner)), runner);

    await expect(outer.compute(3, true)).rejects.toThrow('boom');

    expect(runner.events).toEqual(['begin', 'rollback']);
  });

  it('leaves undecorated methods untouched', () => {
    const outer = new Outer(new Inner());

    expect(outer.plain()).toBe('plain');
  });

  it('fails loudly when no runner is available', () => {
    expect(() => new Inner().add(1)).toThrow(/TransactionRunner/);
  });

  it('keeps the method name', () => {
    expect(Inner.prototype.add.name).toBe('add');
  });

  it('is wired by Nest through the TransactionRunner token', async () => {
    const runner = new FakeRunner();

    @Module({
      providers: [Inner, Outer, { provide: TransactionRunner, useValue: runner }],
    })
    class TestModule {}

    const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
    const result = await moduleRef.get(Outer).compute(5);

    expect(result).toBe(12);
    expect(runner.opened).toBe(1);
  });

  it('rejects being applied to something that is not a method', () => {
    expect(() => {
      Transactional()({}, 'field', { value: 1 } as unknown as PropertyDescriptor);
    }).toThrow(TypeError);
  });
});

describe('named databases', () => {
  it('resolves a distinct token per database and the class for the default', () => {
    expect(getTransactionRunnerToken()).toBe(TransactionRunner);
    expect(getTransactionRunnerToken('default')).toBe(TransactionRunner);
    expect(getTransactionRunnerToken('reports')).not.toBe(getTransactionRunnerToken('billing'));
  });

  it('wires each method to the runner of its database', async () => {
    const main = new FakeRunner();
    const reports = new FakeRunner();

    @Injectable()
    class Both {
      @Transactional()
      async onMain(): Promise<string> {
        return 'main';
      }

      @Transactional('reports')
      async onReports(): Promise<string> {
        return 'reports';
      }
    }

    const moduleRef = await Test.createTestingModule({
      providers: [
        Both,
        { provide: TransactionRunner, useValue: main },
        { provide: getTransactionRunnerToken('reports'), useValue: reports },
      ],
    }).compile();
    const both = moduleRef.get(Both);
    const calls: string[] = [];
    main.run = async (work) => {
      calls.push('main');
      return work();
    };
    reports.run = async (work) => {
      calls.push('reports');
      return work();
    };

    await both.onReports();
    await both.onMain();

    expect(calls).toEqual(['reports', 'main']);
  });

  it('names the database when no runner was provided', () => {
    class Lonely {
      @Transactional('reports')
      async run(): Promise<void> {}
    }

    expect(() => new Lonely().run()).toThrow(/database "reports"/);
  });
});
