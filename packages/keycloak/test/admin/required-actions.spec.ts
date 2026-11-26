import { KeycloakInternalError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { installAdminHarness, ADMIN, adapter, admin, lastAdminRequest } from './harness.js';

installAdminHarness();

describe('required actions and emails', () => {
  it('sets and adds required actions on the user', async () => {
    admin('GET', '/users/u1', { body: { id: 'u1', username: 'alice', requiredActions: ['VERIFY_EMAIL'] } });
    admin('PUT', '/users/u1');

    await adapter.requiredActions.setForUser('u1', ['UPDATE_PASSWORD']);
    expect(lastAdminRequest().json).toMatchObject({ requiredActions: ['UPDATE_PASSWORD'] });

    await adapter.requiredActions.addForUser('u1', ['UPDATE_PASSWORD', 'VERIFY_EMAIL']);
    expect(lastAdminRequest().json).toMatchObject({ requiredActions: ['VERIFY_EMAIL', 'UPDATE_PASSWORD'] });
  });

  it('lists and updates required action providers', async () => {
    admin('GET', '/authentication/required-actions', { body: [{ alias: 'VERIFY_EMAIL' }] });
    admin('GET', '/authentication/required-actions/VERIFY_EMAIL', { body: { alias: 'VERIFY_EMAIL', enabled: true, priority: 1 } });
    admin('PUT', '/authentication/required-actions/VERIFY_EMAIL');

    expect(await adapter.requiredActions.listProviders()).toEqual([{ alias: 'VERIFY_EMAIL' }]);
    await adapter.requiredActions.updateProvider('VERIFY_EMAIL', { defaultAction: true });
    expect(lastAdminRequest().json).toEqual({ alias: 'VERIFY_EMAIL', enabled: true, priority: 1, defaultAction: true });
  });

  it('sends action and verification emails with their options', async () => {
    admin('PUT', '/users/u1/execute-actions-email');
    admin('PUT', '/users/u1/send-verify-email');

    await adapter.requiredActions.executeActionsEmail('u1', ['UPDATE_PASSWORD', 'VERIFY_EMAIL'], {
      clientId: 'app',
      redirectUri: 'http://cb',
      lifespanSeconds: 600,
    });
    expect(lastAdminRequest().json).toEqual(['UPDATE_PASSWORD', 'VERIFY_EMAIL']);
    expect(Object.fromEntries(lastAdminRequest().query)).toEqual({ client_id: 'app', redirect_uri: 'http://cb', lifespan: '600' });

    await adapter.requiredActions.sendPasswordResetEmail('u1');
    expect(lastAdminRequest().json).toEqual(['UPDATE_PASSWORD']);

    await adapter.requiredActions.sendVerifyEmail('u1', { clientId: 'app' });
    expect(lastAdminRequest().path).toBe(`${ADMIN}/users/u1/send-verify-email`);
    expect(Object.fromEntries(lastAdminRequest().query)).toEqual({ client_id: 'app' });
  });

  it('maps a mail server failure to an internal error', async () => {
    admin('PUT', '/users/u1/execute-actions-email', { status: 500, body: { errorMessage: 'Failed to send email' } });

    const error = await adapter.requiredActions.sendPasswordResetEmail('u1').catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(KeycloakInternalError);
    expect((error as KeycloakInternalError).details).toEqual({ status: 500 });
  });
});
