import { beforeEach, describe, expect, it } from 'vitest';
import type { RedisPort } from '../../../src/index.js';
import { eventually, sleep } from '../eventually.js';

export function describePubsubContract(current: () => RedisPort): void {
  describe('pub/sub', () => {
    let redis: RedisPort;

    beforeEach(() => {
      redis = current();
    });

    it('delivers messages to channel and pattern subscribers', async () => {
      const direct: string[] = [];
      const patterned: string[] = [];
      const channelSubscription = await redis.subscribe('news', (message, channel) => direct.push(`${channel}:${message}`));
      const patternSubscription = await redis.psubscribe('ne*', (message, channel, pattern) =>
        patterned.push(`${pattern}|${channel}:${message}`),
      );
      expect(await redis.pubsubChannels('news')).toEqual(['news']);
      await redis.publish('news', 'hello');
      await redis.publish('other', 'ignored');
      await eventually(() => direct.length === 1 && patterned.length === 1);
      expect(direct).toEqual(['news:hello']);
      expect(patterned).toEqual(['ne*|news:hello']);
      await channelSubscription.unsubscribe();
      await patternSubscription.unsubscribe();
      await redis.publish('news', 'after');
      await sleep(50);
      expect(direct).toHaveLength(1);
    });
  });
}
