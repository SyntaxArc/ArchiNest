import type { BaseError } from '@archinest/core';
import type { KafkaMessage } from '../ports/kafka.types.js';

export class MessageQueue {
  private readonly items: KafkaMessage[] = [];
  private failure: BaseError | undefined;
  private wake: (() => void) | undefined;

  get size(): number {
    return this.items.length;
  }

  get failed(): boolean {
    return this.failure !== undefined;
  }

  push(message: KafkaMessage): void {
    this.items.push(message);
    this.wake?.();
  }

  fail(error: BaseError): void {
    this.failure = error;
    this.wake?.();
  }

  clear(): void {
    this.items.length = 0;
  }

  async waitFor(count: number, deadline: number): Promise<void> {
    while (this.items.length < count && this.failure === undefined) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = undefined;
    }
  }

  take(count: number): KafkaMessage[] {
    const failure = this.failure;
    if (failure !== undefined && this.items.length === 0) {
      this.failure = undefined;
      throw failure;
    }
    return this.items.splice(0, count);
  }
}
