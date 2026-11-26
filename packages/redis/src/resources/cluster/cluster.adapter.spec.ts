import { describe, expect, it } from 'vitest';
import { clusterConnection, connectionOver, fake, fakeCluster } from '../../../test/support/fake-redis.js';
import { ClusterAdapter } from './cluster.adapter.js';

describe('ClusterAdapter', () => {
  it('answers cluster admin calls through a master node', async () => {
    const node = fake({
      cluster: async (sub: string, ...rest: unknown[]) => {
        if (sub === 'INFO') return 'cluster_state:ok\r\ncluster_size:1\r\n';
        if (sub === 'NODES') return 'id1 127.0.0.1:7000@17000 myself,master - 0 0 1 connected 0-16383\n';
        if (sub === 'SLOTS') return [[0, 16383, ['127.0.0.1', 7000, 'id1']]];
        if (sub === 'COUNTKEYSINSLOT') return rest[0] === 5 ? 2 : 0;
        return ['k1', 'k2', 'k3'].slice(0, Number(rest[1]));
      },
    });
    const cluster = new ClusterAdapter(clusterConnection(fakeCluster([node])));

    expect(await cluster.clusterInfo()).toEqual({ cluster_state: 'ok', cluster_size: '1' });
    expect((await cluster.clusterNodes())?.[0]?.slots).toEqual([[0, 16383]]);
    expect((await cluster.clusterSlots())?.[0]?.nodes).toEqual([{ host: '127.0.0.1', port: 7000 }]);
    expect(await cluster.clusterKeySlot('foo')).toBe(12182);
    expect(await cluster.clusterCountKeysInSlot(5)).toBe(2);
    expect(await cluster.clusterGetKeysInSlot(5, 2)).toEqual(['k1', 'k2']);
  });

  it('returns null cluster data outside cluster mode', async () => {
    const cluster = new ClusterAdapter(connectionOver(fake()));

    expect(await cluster.clusterInfo()).toBeNull();
    expect(await cluster.clusterKeySlot('k')).toBeNull();
  });
});
