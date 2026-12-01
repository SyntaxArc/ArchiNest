import { KeycloakResourceNotFoundError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { installAdminHarness, server, ADMIN, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('roles', () => {
  it('manages realm roles', async () => {
    admin('GET', '/roles', { body: [{ name: 'admin' }] });
    admin('GET', '/roles/admin', { body: { id: 'r1', name: 'admin' } });
    admin('POST', '/roles', { status: 201 });
    admin('DELETE', '/roles/admin');

    expect(await adapter.roles.listRealm('adm')).toEqual([{ name: 'admin' }]);
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/roles`)[0]?.query ?? [])).toEqual({ search: 'adm' });
    expect(await adapter.roles.getRealm('admin')).toEqual({ id: 'r1', name: 'admin' });
    await adapter.roles.createRealm({ name: 'editor', description: 'x' });
    expect(server.calls('POST', `${ADMIN}/roles`)[0]?.json).toEqual({ name: 'editor', description: 'x' });
    await adapter.roles.deleteRealm('admin');
    expect(lastAdminRequest().method).toBe('DELETE');
  });

  it('manages client roles by client id and caches the client uuid', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }, { id: 'uuid-2', clientId: 'app-other' }] });
    admin('GET', '/clients/uuid-1/roles', { body: [{ name: 'reader' }] });
    admin('POST', '/clients/uuid-1/roles', { status: 201 });
    admin('DELETE', '/clients/uuid-1/roles/reader');

    expect(await adapter.roles.listClient('app')).toEqual([{ name: 'reader' }]);
    await adapter.roles.createClient('app', { name: 'writer' });
    await adapter.roles.deleteClient('app', 'reader');

    expect(server.calls('GET', `${ADMIN}/clients`)).toHaveLength(1);
  });

  it('reports an unknown client as not found', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-2', clientId: 'app-other' }] });

    await expect(adapter.roles.listClient('app')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });
});
