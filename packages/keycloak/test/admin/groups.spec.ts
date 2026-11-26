import { describe, expect, it } from 'vitest';
import { installAdminHarness, server, ADMIN, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('groups', () => {
  it('creates top-level and nested groups', async () => {
    admin('POST', '/groups', { status: 201, headers: { location: `${ADMIN}/groups/g1` } });
    admin('POST', '/groups/g1/children', { status: 201, headers: { location: `${ADMIN}/groups/g2` } });

    expect(await adapter.groups.create('staff')).toBe('g1');
    expect(await adapter.groups.create('eng', 'g1')).toBe('g2');
    expect(lastAdminRequest().json).toEqual({ name: 'eng' });
  });

  it('lists, reads, updates and deletes groups', async () => {
    admin('GET', '/groups', { body: [{ id: 'g1', name: 'staff', path: '/staff' }] });
    admin('GET', '/groups/g1', { body: { id: 'g1', name: 'staff', path: '/staff' } });
    admin('PUT', '/groups/g1');
    admin('DELETE', '/groups/g1');

    expect(await adapter.groups.list({ search: 'sta', first: 0, max: 5, exact: false })).toHaveLength(1);
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/groups`)[0]?.query ?? [])).toEqual({
      search: 'sta',
      first: '0',
      max: '5',
      exact: 'false',
    });
    expect((await adapter.groups.get('g1')).name).toBe('staff');
    await adapter.groups.update('g1', { attributes: { tier: ['gold'] } });
    expect(lastAdminRequest().json).toEqual({ id: 'g1', name: 'staff', path: '/staff', attributes: { tier: ['gold'] } });
    await adapter.groups.delete('g1');
    expect(lastAdminRequest().method).toBe('DELETE');
  });

  it('manages membership', async () => {
    admin('GET', '/groups/g1/members', { body: [{ id: 'u1' }] });
    admin('PUT', '/users/u1/groups/g1');
    admin('DELETE', '/users/u1/groups/g1');
    admin('GET', '/users/u1/groups', { body: [{ id: 'g1' }] });

    expect(await adapter.groups.listMembers('g1', 0, 10)).toEqual([{ id: 'u1' }]);
    await adapter.groups.addUser('u1', 'g1');
    expect(lastAdminRequest().method).toBe('PUT');
    await adapter.groups.removeUser('u1', 'g1');
    expect(lastAdminRequest().method).toBe('DELETE');
    expect(await adapter.groups.listForUser('u1')).toEqual([{ id: 'g1' }]);
  });

  it('maps realm roles onto groups', async () => {
    admin('GET', '/roles/admin', { body: { id: 'r1', name: 'admin' } });
    admin('POST', '/groups/g1/role-mappings/realm');
    admin('DELETE', '/groups/g1/role-mappings/realm');

    await adapter.roleMappings.assignGroupRealmRoles('g1', ['admin']);
    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'admin' }]);
    await adapter.roleMappings.unassignGroupRealmRoles('g1', ['admin']);
    expect(lastAdminRequest().method).toBe('DELETE');
  });
});
