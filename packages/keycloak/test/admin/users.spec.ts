import { KeycloakInternalError, KeycloakResourceNotFoundError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { installAdminHarness, server, ADMIN, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('users', () => {
  it('creates a user with an initial password and returns the id from Location', async () => {
    admin('POST', '/users', { status: 201, headers: { location: `${server.url}${ADMIN}/users/new-id` } });

    const id = await adapter.users.create({
      username: 'bob',
      email: 'bob@example.com',
      password: 'pw',
      temporaryPassword: true,
      attributes: { team: ['blue'] },
      groups: ['/staff'],
    });

    expect(id).toBe('new-id');
    expect(lastAdminRequest().json).toEqual({
      enabled: true,
      username: 'bob',
      email: 'bob@example.com',
      attributes: { team: ['blue'] },
      groups: ['/staff'],
      credentials: [{ type: 'password', value: 'pw', temporary: true }],
    });
  });

  it('creates users without credentials by default and honours enabled false', async () => {
    admin('POST', '/users', { status: 201, headers: { location: `${ADMIN}/users/id-2` } });

    await adapter.users.create({ username: 'bob', enabled: false });

    expect(lastAdminRequest().json).toEqual({ enabled: false, username: 'bob' });
  });

  it('fails when the create response has no Location header', async () => {
    admin('POST', '/users', { status: 201 });

    await expect(adapter.users.create({ username: 'bob' })).rejects.toBeInstanceOf(KeycloakInternalError);
  });

  it('searches, counts and resolves users by username and email', async () => {
    admin('GET', '/users', { body: [{ id: 'u1', username: 'alice' }] });
    admin('GET', '/users/count', { body: 7 });

    const found = await adapter.users.search({ search: 'ali', enabled: true, first: 5, max: 10 });
    const count = await adapter.users.count({ username: 'alice', exact: true });
    const byName = await adapter.users.getByUsername('alice');
    const byEmail = await adapter.users.getByEmail('a@b.c');

    expect(found).toHaveLength(1);
    expect(count).toBe(7);
    expect(byName.id).toBe('u1');
    expect(byEmail.id).toBe('u1');
    const queries = server.requests.filter((request) => request.path === `${ADMIN}/users`).map((r) => Object.fromEntries(r.query));
    expect(queries[0]).toEqual({ search: 'ali', enabled: 'true', first: '5', max: '10', briefRepresentation: 'false' });
    expect(queries[1]).toEqual({ username: 'alice', exact: 'true', max: '1', briefRepresentation: 'false' });
    expect(queries[2]).toEqual({ email: 'a@b.c', exact: 'true', max: '1', briefRepresentation: 'false' });
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/users/count`)[0]?.query ?? [])).toEqual({
      username: 'alice',
      exact: 'true',
    });
  });

  it('reports unknown usernames and emails as not found', async () => {
    admin('GET', '/users', { body: [] });

    await expect(adapter.users.getByUsername('ghost')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
    await expect(adapter.users.getByEmail('ghost@x.y')).rejects.toBeInstanceOf(KeycloakResourceNotFoundError);
  });

  it('merges updates into the current representation', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice', lastName: 'Liddell', enabled: true } });
    admin('PUT', '/users/u1');

    await adapter.users.update('u1', { firstName: 'Alice' });

    expect(lastAdminRequest().method).toBe('PUT');
    expect(lastAdminRequest().json).toEqual({ id: 'u1', username: 'alice', lastName: 'Liddell', enabled: true, firstName: 'Alice' });
  });

  it('toggles enabled, sets passwords and deletes users', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice', enabled: true } });
    admin('PUT', '/users/u1');
    admin('PUT', '/users/u1/reset-password');
    admin('DELETE', '/users/u1');

    await adapter.users.disable('u1');
    expect(server.calls('PUT', `${ADMIN}/users/u1`).at(-1)?.json).toMatchObject({ enabled: false });
    await adapter.users.enable('u1');
    expect(server.calls('PUT', `${ADMIN}/users/u1`).at(-1)?.json).toMatchObject({ enabled: true });

    await adapter.users.setPassword('u1', 'pw');
    expect(lastAdminRequest().json).toEqual({ type: 'password', value: 'pw', temporary: false });
    await adapter.users.resetPassword('u1', 'tmp');
    expect(lastAdminRequest().json).toEqual({ type: 'password', value: 'tmp', temporary: true });

    await adapter.users.delete('u1');
    expect(lastAdminRequest().method).toBe('DELETE');
  });

  it('lists and deletes credentials', async () => {
    admin('GET', '/users/u1/credentials', { body: [{ id: 'c1', type: 'password' }] });
    admin('DELETE', '/users/u1/credentials/c1');

    expect(await adapter.users.listCredentials('u1')).toEqual([{ id: 'c1', type: 'password' }]);
    await adapter.users.deleteCredential('u1', 'c1');
    expect(lastAdminRequest().path).toBe(`${ADMIN}/users/u1/credentials/c1`);
  });

  it('returns empty lists when Keycloak returns nothing', async () => {
    admin('GET', '/users', { status: 200 });
    admin('GET', '/users/count', { status: 200 });

    expect(await adapter.users.search()).toEqual([]);
    expect(await adapter.users.count()).toBe(0);
  });
});
