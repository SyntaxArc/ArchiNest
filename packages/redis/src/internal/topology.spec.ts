import type { Cluster } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { paceTopologyRefresh } from './connection.js';

function fake(status: string) {
  const refresh = vi.fn((callback?: (error?: Error) => void) => callback?.());
  return { refresh, cluster: { status, refreshSlotsCache: refresh } as unknown as Cluster };
}

describe('paceTopologyRefresh', () => {
  it('skips refreshes inside the minimum interval and still answers the caller', () => {
    const { refresh, cluster } = fake('ready');
    let time = 0;
    paceTopologyRefresh(cluster, 250, () => time);
    const done = vi.fn();

    cluster.refreshSlotsCache(done);
    time = 100;
    cluster.refreshSlotsCache(done);
    time = 300;
    cluster.refreshSlotsCache(done);

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenCalledTimes(3);
  });

  it('never delays a cluster that is still connecting', () => {
    const { refresh, cluster } = fake('connecting');
    paceTopologyRefresh(cluster, 1000, () => 0);

    cluster.refreshSlotsCache();
    cluster.refreshSlotsCache();

    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('leaves the client untouched without an interval', () => {
    const { refresh, cluster } = fake('ready');
    paceTopologyRefresh(cluster, 0);

    cluster.refreshSlotsCache();
    cluster.refreshSlotsCache();

    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
