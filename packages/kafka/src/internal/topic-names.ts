import { InvalidArgumentError } from '@archinest/core';

const TOPIC_NAME = /^[a-zA-Z0-9._-]{1,249}$/;

export function isTopicPattern(topic: string): boolean {
  return topic.startsWith('^');
}

function isPatternSource(topic: string): boolean {
  try {
    new RegExp(topic);
    return true;
  } catch {
    return false;
  }
}

function requireTopics(topics: readonly string[], argumentName: string, isValid: (topic: string) => boolean): void {
  if (topics.length === 0 || !topics.every(isValid)) throw new InvalidArgumentError({ argument: argumentName });
}

export function requireTopicNames(topics: readonly string[], argumentName: string): void {
  requireTopics(topics, argumentName, (topic) => TOPIC_NAME.test(topic));
}

export function requireSubscription(topics: readonly string[], argumentName: string): void {
  requireTopics(topics, argumentName, (topic) => (isTopicPattern(topic) ? isPatternSource(topic) : TOPIC_NAME.test(topic)));
}
