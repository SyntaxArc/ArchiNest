import { describe, expect, it } from 'vitest';
import { installAdminHarness, server, ADMIN, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('clients', () => {
  it('lists, reads and creates clients', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1', { body: { id: 'uuid-1', clientId: 'app' } });
    admin('POST', '/clients', { status: 201, headers: { location: `${ADMIN}/clients/uuid-9` } });

    expect(await adapter.clients.list({ clientId: 'ap', search: true, first: 0, max: 5 })).toHaveLength(1);
    expect(Object.fromEntries(server.calls('GET', `${ADMIN}/clients`)[0]?.query ?? [])).toEqual({
      clientId: 'ap',
      search: 'true',
      first: '0',
      max: '5',
    });
    expect((await adapter.clients.get('uuid-1')).clientId).toBe('app');
    expect((await adapter.clients.getByClientId('app')).id).toBe('uuid-1');
    expect(await adapter.clients.create({ clientId: 'new', publicClient: true })).toBe('uuid-9');
    expect(lastAdminRequest().json).toEqual({
      clientId: 'new',
      name: 'new',
      enabled: true,
      protocol: 'openid-connect',
      publicClient: true,
    });
  });

  it('updates and deletes clients and forgets the cached uuid', async () => {
    admin('GET', '/clients', { body: [{ id: 'uuid-1', clientId: 'app' }] });
    admin('GET', '/clients/uuid-1', { body: { id: 'uuid-1', clientId: 'app', enabled: true } });
    admin('PUT', '/clients/uuid-1');
    admin('DELETE', '/clients/uuid-1');
    admin('GET', '/clients/uuid-1/roles', { body: [] });

    await adapter.roles.listClient('app');
    await adapter.clients.update('uuid-1', { description: 'new' });
    expect(lastAdminRequest().json).toEqual({ id: 'uuid-1', clientId: 'app', enabled: true, description: 'new' });
    await adapter.roles.listClient('app');
    await adapter.clients.delete('uuid-1');
    await adapter.roles.listClient('app');

    expect(server.calls('GET', `${ADMIN}/clients`)).toHaveLength(3);
  });

  it('reads and regenerates secrets and reads the service account', async () => {
    admin('GET', '/clients/uuid-1/client-secret', { body: { type: 'secret', value: 'old' } });
    admin('POST', '/clients/uuid-1/client-secret', { body: { type: 'secret', value: 'new' } });
    admin('GET', '/clients/uuid-1/service-account-user', { body: { id: 'sa', username: 'service-account-app' } });

    expect(await adapter.clients.getSecret('uuid-1')).toBe('old');
    expect(await adapter.clients.regenerateSecret('uuid-1')).toBe('new');
    expect((await adapter.clients.getServiceAccountUser('uuid-1')).username).toBe('service-account-app');
  });

  it('returns an empty secret when the client has none', async () => {
    admin('GET', '/clients/uuid-1/client-secret', { body: { type: 'secret' } });

    expect(await adapter.clients.getSecret('uuid-1')).toBe('');
  });
});
