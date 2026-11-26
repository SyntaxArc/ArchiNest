import { describe, expect, it } from 'vitest';
import { installAdminHarness, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('realm', () => {
  it('reads and updates the realm and lists keys', async () => {
    admin('GET', '', { body: { realm: 'r', enabled: true } });
    admin('PUT', '');
    admin('GET', '/keys', { body: { keys: [{ kid: 'k1', algorithm: 'RS256' }] } });

    expect(await adapter.realms.get()).toEqual({ realm: 'r', enabled: true });
    await adapter.realms.update({ displayName: 'R' });
    expect(lastAdminRequest().json).toEqual({ displayName: 'R' });
    expect(await adapter.realms.listKeys()).toEqual([{ kid: 'k1', algorithm: 'RS256' }]);
  });

  it('reads and clears brute force state', async () => {
    admin('GET', '/attack-detection/brute-force/users/u1', { body: { numFailures: 3, disabled: false } });
    admin('DELETE', '/attack-detection/brute-force/users/u1');

    expect((await adapter.attackDetection.getStatus('u1')).numFailures).toBe(3);
    await adapter.attackDetection.clear('u1');
    expect(lastAdminRequest().method).toBe('DELETE');
  });
});
