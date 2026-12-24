import { describe, expect, it } from 'vitest';
import { Workflow, WorkflowQuery, WorkflowRun, WorkflowSignal } from './decorators.js';

@Workflow()
class Greeting {
  private readonly greeting = 'Hello';

  @WorkflowRun()
  async run(name: string): Promise<string> {
    return `${this.greeting}, ${name}`;
  }
}

@Workflow({ name: 'billing.invoice' })
class Invoice {
  @WorkflowRun()
  async run(): Promise<number> {
    return 1;
  }
}

const call = (workflow: object, ...args: unknown[]): unknown => (workflow as (...values: unknown[]) => unknown)(...args);

describe('@Workflow()', () => {
  it('turns the class into the workflow function, named after the class or the option', async () => {
    expect(typeof Greeting).toBe('function');
    expect(Greeting.name).toBe('Greeting');
    expect(Invoice.name).toBe('billing.invoice');
    await expect(call(Greeting, 'Ali')).resolves.toBe('Hello, Ali');
  });

  it('can still be constructed', async () => {
    await expect(new Greeting().run('Sara')).resolves.toBe('Hello, Sara');
  });

  it('needs a run method', () => {
    expect(() => {
      @Workflow()
      class Empty {
        @WorkflowSignal()
        go(): void {}
      }
      return Empty;
    }).toThrow('needs a method marked with @WorkflowRun()');
  });

  it('rejects two handlers with one name', () => {
    expect(() => {
      @Workflow()
      class Twice {
        @WorkflowRun()
        async run(): Promise<void> {}

        @WorkflowQuery('state')
        first(): number {
          return 1;
        }

        @WorkflowQuery('state')
        second(): number {
          return 2;
        }
      }
      return Twice;
    }).toThrow('more than one handler for query:state');
  });
});
