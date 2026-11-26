import { KeycloakResourceNotFoundError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { installAdminHarness, server, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('role mappings', () => {
  it('reads role mappings', async () => {
    admin('GET', '/users/u1/role-mappings', {
      body: {
        realmMappings: [{ name: 'user' }, { name: 'admin' }],
        clientMappings: { app: { id: 'uuid-1', client: 'app', mappings: [{ name: 'reader' }] } },
      },
    });

    expect(await adapter.roleMappings.getForUser('u1')).toEqual({ realmRoles: ['user', 'admin'], clientRoles: { app: ['reader'] } });

    admin('GET', '/users/u1/role-mappings', { body: {} });
    expect(await adapter.roleMappings.getForUser('u1')).toEqual({ realmRoles: [], clientRoles: {} });
  });

  it('assigns and unassigns realm roles using their representations', async () => {
    admin('GET', '/roles/admin', { body: { id: 'r1', name: 'admin' } });
    admin('GET', '/roles/user', { body: { id: 'r2', name: 'user' } });
    admin('POST', '/users/u1/role-mappings/realm');
    admin('DELETE', '/users/u1/role-mappings/realm');

    await adapter.roleMappings.assignRealmRoles('u1', ['admin', 'user']);
    expect(lastAdminRequest().method).toBe('POST');
    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'admin' }, { id: 'r2', name: 'user' }]);

    await adapter.roleMappings.unassignRealmRoles('u1', ['admin']);
    expect(lastAdminRequest().method).toBe('DELETE');
    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'admin' }]);
  });

  it('does not touch mappings when a role does not exist', async () => {
    admin('GET', '/roles/ghost', { status: 404, body: { error: 'Could not find role' } });

    await expect(adapter.roleMappings.assignRealmRoles('u1', ['ghost'])).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    expect(server.requests.some((request) => request.method === 'POST' && request.path.includes('role-mappings'))).toBe(false);
  });

  it('assigns and unassigns client roles', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1/roles/reader', { body: { id: 'cr1', name: 'reader' } });
    admin('POST', '/users/u1/role-mappings/clients/uuid-1');
    admin('DELETE', '/users/u1/role-mappings/clients/uuid-1');

    await adapter.roleMappings.assignClientRoles('u1', 'app', ['reader']);
    expect(lastAdminRequest().json).toEqual([{ id: 'cr1', name: 'reader' }]);
    await adapter.roleMappings.unassignClientRoles('u1', 'app', ['reader']);
    expect(lastAdminRequest().method).toBe('DELETE');
  });
});
