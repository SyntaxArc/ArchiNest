import { CacheError } from '@archinest/core';

export class RedisWatchError extends CacheError {
  constructor() {
    super({ reason: 'a watched key changed, so the transaction was not run' });
  }
}
