import { BaseWorkflow, Workflow, WorkflowQuery, WorkflowRun, WorkflowSignal, WorkflowUpdate } from '@archinest/temporal/workflow';
import { condition } from '@temporalio/workflow';

@Workflow()
export class OrderWorkflow extends BaseWorkflow<{ orderId: string }, string> {
  private readonly items: string[] = [];
  private confirmed = false;

  @WorkflowRun()
  async run(input: { orderId: string }): Promise<string> {
    await condition(() => this.confirmed);
    const receipt = await this.executeActivityWithRetry<string>('chargeOrder', { orderId: input.orderId, items: this.items.length });
    return receipt;
  }

  @WorkflowSignal()
  addItem(item: string): void {
    this.items.push(item);
  }

  @WorkflowSignal('confirm')
  confirmOrder(): void {
    this.confirmed = true;
  }

  @WorkflowQuery()
  itemCount(): number {
    return this.items.length;
  }

  @WorkflowUpdate()
  replaceItems(items: string[]): number {
    this.items.splice(0, this.items.length, ...items);
    return this.items.length;
  }
}

@Workflow({ name: 'order.parent' })
class ParentOrderWorkflow extends BaseWorkflow<string, string> {
  @WorkflowRun()
  async run(orderId: string): Promise<string> {
    return this.executeChildWorkflow<string>('order.child', orderId);
  }
}

@Workflow({ name: 'order.child' })
class ChildOrderWorkflow {
  @WorkflowRun()
  async run(orderId: string): Promise<string> {
    return `child ${orderId}`;
  }
}

export { ParentOrderWorkflow as 'order.parent', ChildOrderWorkflow as 'order.child' };
