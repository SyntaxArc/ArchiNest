import type { KeycloakConnection, KeycloakRequest } from '../../internal/keycloak.connection.js';
import { asArray, toTokenSet } from '../../internal/payload.js';
import type { RptPermission, TokenSet } from './oidc.types.js';

export const UMA_TICKET_GRANT = 'urn:ietf:params:oauth:grant-type:uma-ticket';

async function ticketGrant(
  connection: KeycloakConnection,
  bearer: string,
  form: NonNullable<KeycloakRequest['form']>,
): Promise<unknown> {
  const response = await connection.request({
    method: 'POST',
    path: `${connection.openIdPath}/token`,
    kind: 'other',
    bearer,
    form: { grant_type: UMA_TICKET_GRANT, ...form },
  });
  return response.data;
}

export async function requestRpt(
  connection: KeycloakConnection,
  accessToken: string,
  audience: string,
  permissions: string[],
): Promise<TokenSet> {
  return toTokenSet(await ticketGrant(connection, accessToken, { audience, permission: permissions }));
}

export async function grantedPermissions(
  connection: KeycloakConnection,
  accessToken: string,
  audience: string,
  permissions: string[],
  extra: Record<string, string> = {},
): Promise<RptPermission[]> {
  const form = { permission: permissions, response_mode: 'permissions', audience, ...extra };
  return asArray<RptPermission>(await ticketGrant(connection, accessToken, form));
}
