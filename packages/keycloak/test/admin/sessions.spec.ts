import { describe, expect, it } from 'vitest';
import { installAdminHarness, ADMIN, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('sessions', () => {
  it('lists user sessions, logs users out and deletes sessions', async () => {
    admin('GET', '/users/u1/sessions', { body: [{ id: 's1' }] });
    admin('POST', '/users/u1/logout');
    admin('DELETE', '/sessions/s1');

    expect(await adapter.sessions.listForUser('u1')).toEqual([{ id: 's1' }]);
    await adapter.sessions.logoutUser('u1');
    expect(lastAdminRequest().method).toBe('POST');
    await adapter.sessions.delete('s1');
    expect(lastAdminRequest().path).toBe(`${ADMIN}/sessions/s1`);
  });

  it('lists client sessions by client id', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1/user-sessions', { body: [{ id: 's1' }] });

    expect(await adapter.sessions.listForClient('app', 0, 20)).toEqual([{ id: 's1' }]);
    expect(Object.fromEntries(lastAdminRequest().query)).toEqual({ first: '0', max: '20' });
  });
});
