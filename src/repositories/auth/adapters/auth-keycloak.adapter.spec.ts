import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { KeycloakInvalidCredentialsError } from '@archinest/core';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';
import { AuthKeycloakAdapter } from './auth-keycloak.adapter.js';

let keycloak: KeycloakMock;
let adapter: AuthKeycloakAdapter;

beforeEach(async () => {
  keycloak = new KeycloakMock();
  const moduleRef = await Test.createTestingModule({
    imports: [KeycloakModule.forTesting({ mock: keycloak })],
    providers: [AuthKeycloakAdapter],
  }).compile();
  adapter = moduleRef.get(AuthKeycloakAdapter);
  const id = await keycloak.users.create({ username: 'grace', enabled: true });
  await keycloak.users.setPassword(id, 'secret-pw');
});

describe('AuthKeycloakAdapter', () => {
  it('maps a password grant to issued tokens', async () => {
    const tokens = await adapter.passwordGrant('grace', 'secret-pw');

    expect(tokens).toMatchObject({ tokenType: 'Bearer', expiresIn: 300 });
    expect(tokens.accessToken).toEqual(expect.any(String));
    expect(tokens.refreshToken).toEqual(expect.any(String));
  });

  it('keeps the Keycloak error for bad credentials', async () => {
    await expect(adapter.passwordGrant('grace', 'nope')).rejects.toBeInstanceOf(KeycloakInvalidCredentialsError);
  });

  it('rotates the refresh token and ends the session on logout', async () => {
    const first = await adapter.passwordGrant('grace', 'secret-pw');
    const second = await adapter.refreshGrant(first.refreshToken as string);

    await adapter.endSession(second.refreshToken as string);

    await expect(adapter.refreshGrant(second.refreshToken as string)).rejects.toBeInstanceOf(
      KeycloakInvalidCredentialsError,
    );
  });
});
