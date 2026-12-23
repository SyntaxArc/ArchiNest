import { KeycloakInsufficientPermissionsError, KeycloakInvalidCredentialsError } from '@archinest/core';
import { decodeJwt } from 'jose';
import type { MockStore } from '../../mocks/mock-store.js';
import type { MockTokens } from '../../mocks/mock-tokens.js';
import { grantsFor, isAsked } from '../../mocks/stores/authz-evaluate.js';
import type { TokenSet } from './oidc.types.js';

export async function mockRpt(
  store: MockStore,
  tokens: MockTokens,
  accessToken: string,
  audience: string,
  permissions: string[],
): Promise<TokenSet> {
  const claims = await tokens.verifier.verify(accessToken);
  const all = grantsFor(store, audience, String(claims.sub));
  const wanted = permissions.map((permission) => {
    const [resource, scope] = permission.split('#');
    return { ...(resource ? { resource } : {}), ...(scope ? { scope } : {}) };
  });
  const granted = all.flatMap((permission) => {
    if (wanted.length === 0) return [permission];
    const asked = wanted.filter((one) => isAsked([permission], one));
    if (asked.length === 0) return [];
    const scopes = permission.scopes.filter((scope) => asked.some((one) => one.scope === undefined || one.scope === scope));
    return [{ ...permission, scopes }];
  });
  if (granted.length === 0) throw new KeycloakInsufficientPermissionsError({ status: 403 });
  const rpt = await tokens.issueToken({
    sub: String(claims.sub),
    ...(typeof claims['preferred_username'] === 'string' ? { username: claims['preferred_username'] } : {}),
    audience,
    claims: { authorization: { permissions: granted } },
  });
  return { accessToken: rpt, tokenType: 'Bearer', expiresIn: store.lifespan };
}

export async function assertionGrant(
  store: MockStore,
  tokens: MockTokens,
  assertion: string,
  scope = 'openid',
): Promise<TokenSet> {
  let subject: string | undefined;
  try {
    subject = decodeJwt(assertion).sub;
  } catch (error) {
    throw new KeycloakInvalidCredentialsError({ status: 400 }, { cause: error });
  }
  const link = [...store.userState.federated].find(([, identities]) =>
    [...identities.values()].some((identity) => identity.userId === subject),
  );
  const user = link === undefined ? undefined : store.users.get(link[0]);
  if (user === undefined) throw new KeycloakInvalidCredentialsError({ status: 400 });
  const accessToken = await tokens.issueToken({
    sub: user.representation.id,
    username: user.representation.username,
    scopes: scope.split(' '),
  });
  return { accessToken, tokenType: 'Bearer', expiresIn: store.lifespan };
}
