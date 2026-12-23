import { channel } from 'node:diagnostics_channel';
import type { KafkaMessage } from '../ports/kafka.types.js';

const started = channel('archinest:kafka:process:start');
const ended = channel('archinest:kafka:process:end');

export class ProcessingChannel {
  private open: { groupId: string; messages: readonly KafkaMessage[] } | undefined;

  constructor(private readonly groupId: string) {}

  start(messages: readonly KafkaMessage[]): void {
    this.end();
    if (messages.length === 0 || !started.hasSubscribers) return;
    this.open = { groupId: this.groupId, messages };
    started.publish(this.open);
  }

  end(): void {
    if (this.open === undefined) return;
    ended.publish(this.open);
    this.open = undefined;
  }
}
