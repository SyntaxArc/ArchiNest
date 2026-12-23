import { InvalidArgumentError } from '@archinest/core';

const TOPIC_NAME = /^[a-zA-Z0-9._-]{1,249}$/;

export function requireTopicNames(topics: readonly string[], argumentName: string): void {
  if (topics.length === 0 || topics.some((topic) => !TOPIC_NAME.test(topic))) {
    throw new InvalidArgumentError({ argumentName });
  }
}
