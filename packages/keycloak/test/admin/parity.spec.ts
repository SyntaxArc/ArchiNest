import { describe, expect, it } from 'vitest';
import { KeycloakMock } from '../../src/index.js';
import { adapter, admin, installAdminHarness, lastAdminRequest, server } from './harness.js';

installAdminHarness();

const created = (id: string): { status: number; headers: Record<string, string> } => ({
  status: 201,
  headers: { location: `/admin/realms/r/x/${id}` },
});

describe('clients.create', () => {
  it('sends the defaults of a confidential client with a service account', async () => {
    admin('POST', '/clients', created('c1'));

    await adapter.clients.create({ clientId: 'shop' });

    expect(lastAdminRequest().json).toEqual({
      clientId: 'shop',
      name: 'shop',
      enabled: true,
      protocol: 'openid-connect',
      publicClient: false,
      serviceAccountsEnabled: true,
      clientAuthenticatorType: 'client-secret',
    });
  });

  it('lets the input win and gives a public client no service account', async () => {
    admin('POST', '/clients', created('c1'));

    await adapter.clients.create({ clientId: 'spa', publicClient: true, name: 'Web' });

    expect(lastAdminRequest().json).toEqual({
      clientId: 'spa',
      name: 'Web',
      enabled: true,
      protocol: 'openid-connect',
      publicClient: true,
    });
  });

  it('creates in another realm', async () => {
    server.on('POST', '/admin/realms/other/clients', created('c9'));

    await expect(adapter.clients.create({ clientId: 'shop' }, true, 'other')).resolves.toBe('c9');
  });
});

describe('groups', () => {
  it('creates a group with attributes and returns the existing one when asked to skip', async () => {
    admin('POST', '/groups', { status: 409, body: { errorMessage: "Top level group named 'staff' already exists." } });
    admin('GET', '/group-by-path/staff', { body: { id: 'g1', name: 'staff', path: '/staff' } });

    await expect(adapter.groups.create({ name: 'staff', attributes: { team: ['a'] } }, undefined, true)).resolves.toBe('g1');
    expect(server.requests.find((request) => request.method === 'POST' && request.path.endsWith('/groups'))?.json).toEqual({
      name: 'staff',
      attributes: { team: ['a'] },
    });
    await expect(adapter.groups.create('staff')).rejects.toMatchObject({ code: 'KEYCLOAK_RESOURCE_EXISTS' });
  });

  it('reads the full hierarchy and finds a subgroup by path', async () => {
    admin('GET', '/groups/g1', { body: { id: 'g1', name: 'staff', path: '/staff' } });
    admin('GET', '/groups/g1/children', { body: [{ id: 'g2', name: 'dev', path: '/staff/dev' }] });
    admin('GET', '/groups/g2/children', { body: [{ id: 'g3', name: 'web', path: '/staff/dev/web' }] });
    admin('GET', '/groups/g3/children', { body: [] });

    const group = await adapter.groups.get('g1', true);

    expect(adapter.groups.findSubgroup(group, '/staff/dev/web')?.id).toBe('g3');
    expect(adapter.groups.findSubgroup(group, '/staff/ops')).toBeUndefined();
  });

  it('passes the query of a user groups listing', async () => {
    admin('GET', '/users/u1/groups', { body: [] });

    await adapter.groups.listForUser('u1', { search: 'dev', max: 5, briefRepresentation: false });

    expect(Object.fromEntries(new URLSearchParams(lastAdminRequest().query))).toEqual({
      search: 'dev',
      max: '5',
      briefRepresentation: 'false',
    });
  });
});

describe('composite roles by name', () => {
  it('adds the roles that exist and skips the rest', async () => {
    admin('GET', '/roles/reader', { body: { id: 'r1', name: 'reader' } });
    admin('GET', '/roles/gone', { status: 404 });
    admin('POST', '/roles/manager/composites');

    await adapter.roleComposites.addToRealmRoleByName('manager', ['reader', 'gone']);

    expect(lastAdminRequest().json).toEqual([{ id: 'r1', name: 'reader' }]);
  });
});

describe('the mock', () => {
  it('matches the adapter for defaults, hierarchy and composites', async () => {
    const mock = new KeycloakMock();
    const staff = await mock.groups.create('staff');
    await mock.groups.create({ name: 'dev', attributes: { a: ['1'] } }, staff);
    expect(await mock.groups.create('staff', undefined, true)).toBe(staff);
    const tree = await mock.groups.get(staff, true);
    expect(mock.groups.findSubgroup(tree, '/staff/dev')?.attributes).toEqual({ a: ['1'] });

    const client = await mock.clients.create({ clientId: 'shop' });
    expect(await mock.clients.get(client)).toMatchObject({ serviceAccountsEnabled: true, name: 'shop' });

    await mock.roles.createRealm({ name: 'manager' });
    await mock.roles.createRealm({ name: 'reader' });
    await mock.roleComposites.addToRealmRoleByName('manager', ['reader', 'gone']);
    expect((await mock.roleComposites.listOfRealmRole('manager')).map((role) => role.name)).toEqual(['reader']);
  });
});

describe('clearAllCaches', () => {
  it('forgets the admin token and the client ids', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1', { body: { id: 'uuid-1', clientId: 'app' } });
    await adapter.clients.getByClientId('app');

    adapter.clearAllCaches();
    await adapter.clients.getByClientId('app');

    expect(server.requests.filter((request) => request.path.endsWith('/token'))).toHaveLength(2);
    expect(server.requests.filter((request) => request.path.endsWith('/clients'))).toHaveLength(2);
  });
});
