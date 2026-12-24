import { Admin } from '@platformatic/kafka';
import type { KafkaConfigSection } from '@archinest/core';
import { baseOptions } from './client-options.js';
import { isTopicPattern } from './topic-names.js';

export class TopicSubscription {
  readonly hasPatterns: boolean;
  private readonly names: string[];
  private readonly patterns: RegExp[];
  private admin: Admin | undefined;

  constructor(
    private readonly config: KafkaConfigSection,
    topics: readonly string[],
  ) {
    this.names = topics.filter((topic) => !isTopicPattern(topic));
    this.patterns = topics.filter(isTopicPattern).map((source) => new RegExp(source));
    this.hasPatterns = this.patterns.length > 0;
  }

  async topics(): Promise<string[]> {
    if (!this.hasPatterns) return [...this.names];
    this.admin ??= new Admin(baseOptions(this.config));
    const existing = await this.admin.listTopics();
    const matched = existing.filter((topic) => this.patterns.some((pattern) => pattern.test(topic)));
    return [...new Set([...this.names, ...matched])].sort();
  }

  async close(): Promise<void> {
    await this.admin?.close();
  }
}
