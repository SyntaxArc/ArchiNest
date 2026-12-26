---
title: Keycloak Adapter Tutorial
description: Manage users and roles, verify tokens, protect routes with guards and decorators, and test everything with an in-memory Keycloak.
---

# Keycloak Adapter Tutorial

`@archinest/keycloak` talks to Keycloak over its OpenID Connect and admin REST endpoints. It verifies tokens against
the realm keys, provides Nest guards and decorators, and ships an in-memory mock that signs real tokens.

## Installation

```bash
npm install @archinest/keycloak @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

Node 22 or later is required. No Keycloak SDK is used.

## Configuration

The settings are the `KEYCLOAK` section. Keep the secrets in the environment.

```bash
KEYCLOAK__SERVER_URL=https://sso.example.com
KEYCLOAK__REALM_NAME=shop
KEYCLOAK__CLIENT_ID=shop-api
KEYCLOAK__CLIENT_SECRET_KEY=change-me
KEYCLOAK__ADMIN__IS_ENABLED=true
KEYCLOAK__ADMIN__REALM_NAME=shop
KEYCLOAK__ADMIN__CLIENT_ID=shop-admin
KEYCLOAK__ADMIN__CLIENT_SECRET_KEY=change-me
```

| Field | Default | Meaning |
| --- | --- | --- |
| `SERVER_URL` | `http://localhost:8080` | Base URL; add `/auth` only for a server that still uses it |
| `REALM_NAME` | `master` | Realm the application authenticates against |
| `CLIENT_ID`, `CLIENT_SECRET_KEY` | empty | Client of the application; leave the secret empty for a public client |
| `ADMIN__IS_ENABLED` | `false` | Allow admin calls; without it they fail with `ConfigurationError` |
| `ADMIN__REALM_NAME`, `ADMIN__CLIENT_ID` | `master`, `admin-cli` | Where the admin token comes from |
| `TIMEOUT`, `MAX_RETRIES` | `10`, `1` | Request timeout in seconds; extra attempts for GET requests |
| `POOL_MAXSIZE` | unset | Most open connections per host |
| `PROXIES` | empty | Proxy per scheme, as JSON with the keys `http`, `https` or `all` |
| `CUSTOM_HEADERS` | empty | Headers added to every request, as JSON |
| `TLS__VERIFY_SSL` | `true` | `false`, or the path of the CA file that signed the server certificate |
| `TLS__CLIENT_CERT_FILE`, `TLS__CLIENT_KEY_FILE` | empty | Client certificate; one file may hold both |
| `TOKEN_VALIDATION__IS_REMOTE_ENABLED` | `true` | The guards ask Keycloak about every request, so a logged out token is refused |
| `TOKEN_VALIDATION__EXPECTED_ISSUER` | empty | Set when the public hostname differs from `SERVER_URL` |
| `TOKEN_VALIDATION__EXPECTED_AUDIENCE` | empty | Require this `aud` when set |
| `TOKEN_VALIDATION__REQUIRE_ORGANIZATION` | `false` | Require one selected organization on every request |
| `REMOTE_CACHE_TTL_SECONDS` | `0` | Cache introspection, UserInfo and permission lookups |

The admin token is obtained with the first of these that is set: `ADMIN__USERNAME` and `ADMIN__PASSWORD`,
`ADMIN__CLIENT_SECRET_KEY`, or the service account of the application client. Without `PROXIES` the variables
`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and `NO_PROXY` apply. All fields, including key caching, are in the
[configuration reference](../../api_reference/configs.md#core.KeycloakConfigSection).

## Module wiring

`KeycloakModule` reads the global configuration:

```ts
import { Module } from '@nestjs/common';
import { KeycloakModule } from '@archinest/keycloak';

@Module({ imports: [KeycloakModule] })
export class AppModule {}
```

Import `KeycloakModule.forRoot({ registerGuards: true })` instead to protect every HTTP route. `forRoot` also takes
`config`, a section that replaces the global one, and `forRootAsync` takes a factory that returns a section.

The module is global. It provides [`KeycloakPort`](../../api_reference/adapters/keycloak.md#keycloak.KeycloakPort)
and one port per area, such as `OidcPort`, `UsersPort` and `RoleMappingsPort`. Inject the port you use, not the
adapter.

## Basic usage

A repository holds the calls to Keycloak, so that the logic does not depend on it.

```ts title="src/repositories/account.repository.ts"
import { Injectable } from '@nestjs/common';
import { OidcPort, RoleMappingsPort, UsersPort } from '@archinest/keycloak';

@Injectable()
export class AccountRepository {
  constructor(
    private readonly users: UsersPort,
    private readonly roles: RoleMappingsPort,
    private readonly oidc: OidcPort,
  ) {}

  async create(username: string, password: string, roles: string[]): Promise<string> {
    const userId = await this.users.create({ username, password, enabled: true });
    await this.roles.assignRealmRoles(userId, roles);
    return userId;
  }

  async login(username: string, password: string): Promise<string> {
    return (await this.oidc.getToken(username, password)).accessToken;
  }
}
```

The same calls run against the mock:

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { KeycloakInvalidCredentialsError } from '@archinest/core';
import { KeycloakModule, OidcPort, RolesPort, UsersPort } from '@archinest/keycloak';

const moduleRef = await Test.createTestingModule({
  imports: [KeycloakModule.forTesting()],
  providers: [AccountRepository],
}).compile();

await moduleRef.get(RolesPort).createRealm({ name: 'support' });
const accounts = moduleRef.get(AccountRepository);
const userId = await accounts.create('ada', 'example-password', ['support']);

const tokens = moduleRef.get(OidcPort);
const user = await tokens.verifyToken(await accounts.login('ada', 'example-password'));
console.log(user.username, user.sub === userId, user.hasRealmRole('support'));
console.log((await moduleRef.get(UsersPort).getByUsername('ada')).enabled);

try {
  await accounts.login('ada', 'wrong');
} catch (error) {
  if (error instanceof KeycloakInvalidCredentialsError) console.log(error.code, error.httpStatus);
}
await moduleRef.close();
```

```text title="Output"
ada true true
true
KEYCLOAK_INVALID_CREDENTIALS 401
```

### Tokens

[`OidcPort`](../../api_reference/adapters/keycloak.md#keycloak.OidcPort) covers the password, client credentials,
authorization code and refresh grants, token exchange, logout, revocation, introspection, UserInfo and UMA permission
checks. `verifyToken` checks the signature against the realm keys, the expiry, the issuer, the audience when one is
configured, and that the token is an access token. Pass `remote: true` to also introspect the token at Keycloak.
`clearAllCaches()` of `KeycloakPort` drops the cached keys and lookups.

## Admin resources

Each area of the admin API is a port, and also a property of `KeycloakPort`:

| Area | Ports |
| --- | --- |
| Accounts | `UsersPort`, `SessionsPort`, `GroupsPort`, `RequiredActionsPort`, `AttackDetectionPort` |
| Roles | `RolesPort`, `RolesByIdPort`, `RoleCompositesPort`, `RoleMappingsPort`, `ScopeMappingsPort` |
| Clients | `ClientsPort`, `ClientScopesPort`, `ProtocolMappersPort`, `ClientPoliciesPort`, `ClientCertificatesPort` |
| Realm | `RealmsPort`, `RealmEventsPort`, `ComponentsPort`, `IdentityProvidersPort` |
| Organizations | `OrganizationsPort`, `OrganizationGroupsPort` |
| Authorization | `AuthorizationPort`, `AuthzResourcesPort`, `AuthzScopesPort`, `AuthzPoliciesPort`, `AuthzPermissionsPort` |
| Protocols | `UmaPort`, `AuthzenPort`, `AuthenticationFlowsPort`, `AuthenticatorsPort` |

Two kinds of client identifier appear. Methods for client roles take the readable `clientId` such as `shop-api`.
`clients.get`, `update`, `delete` and `getSecret` take the internal uuid that `clients.create` returns. `update`
methods of users, clients and groups merge your fields into the current object.

`clients.create` makes an enabled OpenID Connect client, confidential with a service account unless you say otherwise.
`groups.create` takes a name or a group with attributes, and `groups.list` can return the whole hierarchy.
`RoleCompositesPort.addToRealmRoleByName` and `addToClientRoleByName` add composites by role name and skip names that
do not exist.

## Guards and decorators

`KeycloakAuthGuard` verifies the `Authorization: Bearer` token and sets the user of the request. Unless
`TOKEN_VALIDATION__IS_REMOTE_ENABLED` is `false`, it also reads UserInfo from Keycloak, so a logged out token is
refused; the token needs the `openid` scope for that. The subject must be a UUID. `RolesGuard` then checks what the
route requires.

| Decorator | Effect |
| --- | --- |
| `@Public()` | No authentication, on a handler or a class. It is the decorator of `@archinest/core`, so other packages use it too: the [health routes](../health_checks.md) are public |
| `@Roles(...names)` | Any one of the roles |
| `@AllRoles(...names)` | Every role |
| `@Scopes(...names)` | Every scope |
| `@ResourceOwner({ resourceType, param, adminRoles? })` | The path parameter equals the subject, or an admin role |
| `@RequirePermissions(['orders', 'read'])` | Every UMA permission, asked from Keycloak |
| `@RequireOrganization(required?)` | Overrides `TOKEN_VALIDATION__REQUIRE_ORGANIZATION` |
| `@CurrentUser(property?)` | The [`AuthenticatedUser`](../../api_reference/adapters/keycloak.md#keycloak.AuthenticatedUser) |
| `@CurrentActor()`, `@CurrentOwner()` | Who acts, and who owns new data |

A role matches a realm role or a role of `KEYCLOAK__CLIENT_ID`. Handler decorators override class decorators. A
missing or invalid token answers 401. A missing role or scope answers 403 with the missing items in `details`.

```ts title="src/controllers/account.controller.ts"
import { Controller, Get, Param } from '@nestjs/common';
import { CurrentUser, Public, ResourceOwner, Roles } from '@archinest/keycloak';

@Controller()
export class AccountController {
  @Public()
  @Get('health')
  health(): string {
    return 'ok';
  }

  @Get('me')
  me(@CurrentUser('username') username: string): string {
    return username;
  }

  @Roles('support')
  @Get('tickets')
  tickets(): string[] {
    return [];
  }

  @ResourceOwner({ resourceType: 'account', param: 'accountId', adminRoles: ['admin'] })
  @Get('accounts/:accountId')
  account(@Param('accountId') accountId: string): string {
    return accountId;
  }
}
```

```ts
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { AppUtils, BaseConfig, LanguageType } from '@archinest/core';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';

@Module({ imports: [KeycloakModule.forTesting({ registerGuards: true })], controllers: [AccountController] })
class GuardedModule {}

class GuardedConfig extends BaseConfig {
  override LANGUAGE = LanguageType.En;
}

const guardedConfig = BaseConfig.setGlobal(new GuardedConfig());

const app = await AppUtils.createHttpApp(GuardedModule, guardedConfig, { nest: { logger: false } });
await app.listen(0, '127.0.0.1');

const [me, other] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
const token = await app.get(KeycloakMock).issueToken({ sub: me, username: 'ada' });
const base = await app.getUrl();
for (const path of ['health', 'me', 'tickets', `accounts/${me}`, `accounts/${other}`]) {
  const response = await fetch(`${base}/${path}`, { headers: { authorization: `Bearer ${token}` } });
  console.log(path.split('/')[0], response.status);
}
console.log((await fetch(`${base}/me`)).status);
await app.close();
```

```text title="Output"
health 200
me 200
tickets 403
accounts 200
accounts 403
401
```

The guards read HTTP requests only and reject every other context. For gRPC use the guards described in
[gRPC](../grpc.md). To read the token from a cookie or another header, subclass `KeycloakTokenExtractor` and pass it as
the `tokenExtractor` option.

## Resource ownership

The actor is who performs the request. It is the outermost `act` claim of an impersonated or exchanged token, and
otherwise the user. The owner is whom new data belongs to: the selected organization, otherwise the user. Store both
the owner id and its type, because an id alone does not tell a user from an organization.

`@CurrentActor()` and `@CurrentOwner()` give them in a controller. Code that a handler calls, such as a logic class,
reads them without a parameter with `getAuthenticatedActor()`, `getAuthenticatedOwner()` and
`getAuthenticatedActorAndOwner()`, which throw `KeycloakMissingTokenError` when nobody is authenticated.
`AuthContextManager.get()` returns the `AuthenticatedUser` or `undefined`, and `set` and `clear` change it for work
outside a request. Other guards and pipes run before the context is set. `authenticatedActor(user)` and
`resolveOwner(user)` do the same from an `AuthenticatedUser`.

```ts
import { resolveOwner } from '@archinest/core';
import { AuthenticatedUser, authenticatedActor } from '@archinest/keycloak';

const impersonated = AuthenticatedUser.fromClaims({
  sub: '7b0b2f5e-0d8f-4c1a-9a57-0a3f6f0f9a11',
  act: { sub: 'support-agent' },
});

console.log(authenticatedActor(impersonated));
const owner = resolveOwner(impersonated);
console.log(owner.type, owner.ownerId);
```

```text title="Output"
{ id: 'support-agent', type: 'USER' }
USER 7b0b2f5e-0d8f-4c1a-9a57-0a3f6f0f9a11
```

Resolving an owner fails closed. A wildcard scope (`organization:*`), an organization scope without a selection,
claims that disagree and ids that are not UUIDs are all refused. Neither helper authorizes an operation; that stays in
the logic.

## Organizations

Enable the organization scope in Keycloak and add the organization mapper with its id, to UserInfo. When the token
scope asks for organizations, `KeycloakAuthGuard` reads UserInfo and fills `organizations` and
`selectedOrganization` of the user. A request that names several organizations is refused unless it asks for
`organization:*`, which selects none.

```ts
import 'reflect-metadata';
import { resolveOwner } from '@archinest/core';
import { KeycloakMock, withOrganizationContext } from '@archinest/keycloak';

const keycloak = new KeycloakMock();
await keycloak.realms.update({ organizationsEnabled: true });

const memberId = await keycloak.users.create({ username: 'ada', password: 'example-password' });
const organizationId = await keycloak.organizations.create({ name: 'Acme', alias: 'acme' });
await keycloak.organizations.addUser(memberId, organizationId);

const { accessToken } = await keycloak.oidc.getToken('ada', 'example-password', { scope: 'openid organization' });
const verified = await keycloak.oidc.verifyToken(accessToken);
const userInfo = await keycloak.oidc.getUserInfo(accessToken);
const member = withOrganizationContext(verified, { userInfo, required: true });

console.log(Object.keys(member.organizations), member.selectedOrganization?.id === organizationId);
console.log(resolveOwner(member).type);
```

```text title="Output"
[ 'acme' ] true
ORGANIZATION
```

The guards do these steps for you. Set `KEYCLOAK__TOKEN_VALIDATION__REQUIRE_ORGANIZATION=true`, or use `@RequireOrganization()`, to
reject personal and wildcard requests. Custom organization attributes appear on the organization claim.

## Health

`keycloak.check()` never throws. It returns `status`, `latencyMs` and the issuer or the error, ready for a readiness
route. See [Health Checks and Shutdown](../health_checks.md).

## Error handling

Every failure is a domain error with a `KEYCLOAK_*` code.

| Situation | Error | Status |
| --- | --- | --- |
| Wrong credentials, invalid refresh token or code | `KeycloakInvalidCredentialsError` | 401 |
| Missing, invalid or expired token | `KeycloakMissingTokenError`, `KeycloakInvalidTokenError`, `KeycloakTokenExpiredError` | 401 |
| Missing permission | `KeycloakInsufficientPermissionsError` | 403 |
| Unknown object | `KeycloakResourceNotFoundError` | 404 |
| Duplicate or conflicting object | `KeycloakResourceExistsError`, `KeycloakConflictError` | 409 |
| Too many requests | `KeycloakRateLimitedError` | 429 |
| Keycloak unreachable or answering 502 to 504 | `KeycloakUnavailableError` | 503 |
| No answer within `TIMEOUT` | `KeycloakConnectionTimeoutError` | 504 |
| Password refused by the policy of the realm | `PasswordPolicyError` | 400 |
| Rejected application or admin credentials, other server errors | `KeycloakInternalError` | 500 |

A duplicate user, client, role or realm is a `UserAlreadyExistsError`, `ClientAlreadyExistsError`,
`RoleAlreadyExistsError` or `RealmAlreadyExistsError`, all of them `KeycloakResourceExistsError`.
`realms.create`, `roles.createRealm`, `roles.createClient` and `clients.create` leave an existing object alone. Pass
`false` as `skipExists` to get the error instead.

## Testing

`KeycloakModule.forTesting()` replaces the adapter with [`KeycloakMock`](../../api_reference/adapters/keycloak.md#keycloak.KeycloakMock).
The mock keeps users, roles, clients and organizations in memory and verifies tokens with the same code as production.
Its client id is `test-client`.

- `issueToken` accepts `sub`, `username`, `realmRoles`, `clientRoles`, `scopes`, `audience`, `claims` and
  `expiresInSeconds`; a negative value gives an expired token.
- `sentEmails` records action and verification emails.
- `setHealthy(false)` makes `check()` report `down`.
- `reset()` empties the store.

## See also

- [API reference](../../api_reference/adapters/keycloak.md)
- [gRPC](../grpc.md)
- [Configuration](../config_management.md)
- [Error handling](../error_handling.md)
