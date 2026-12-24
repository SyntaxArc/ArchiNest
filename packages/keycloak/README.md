# @archinest/keycloak

Keycloak for NestJS applications: an adapter over the OpenID Connect and admin REST endpoints with one port per API area, local JWT verification against the realm JWKS, Nest guards and decorators, and an in-memory mock that signs real tokens. It talks plain HTTP through `node:http` and `node:https` and uses no Keycloak SDK. The Keycloak and auth config sections, the errors, and the JWT, password and TOTP helpers live in `@archinest/core`, because none of them needs a Keycloak connection.

[Documentation](https://syntaxarc.github.io/ArchiNest/tutorials/adapters/keycloak/) · [API reference](https://syntaxarc.github.io/ArchiNest/api_reference/adapters/keycloak/) · [Changelog](https://syntaxarc.github.io/ArchiNest/community/changelog/) · [Issues](https://github.com/SyntaxArc/ArchiNest/issues)

Part of [ArchiNest](https://github.com/SyntaxArc/ArchiNest), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). Needs Node 22 or later and NestJS 12. The package is an ES module.

## Installation

```bash
npm install @archinest/keycloak @archinest/core @nestjs/common @nestjs/core reflect-metadata rxjs
```

The adapter is verified against Keycloak 26.8.2.

## Configuration

`KeycloakConfigSection` is a core section, and `BaseConfig` carries it as `KEYCLOAK`. Set it with `KEYCLOAK__FIELD`
variables. It is valid with its defaults, so an application that does not use Keycloak is unaffected.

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
[configuration reference](https://syntaxarc.github.io/ArchiNest/api_reference/configs/#core.KeycloakConfigSection).

## Module

`src/app.module.ts`

```ts
import { Module } from '@nestjs/common';
import { KeycloakModule } from '@archinest/keycloak';

@Module({ imports: [KeycloakModule] })
export class AppModule {}
```

The module reads the global configuration, which `BaseConfig.setGlobal()` or `ConfigModule.forRoot()` of
`@archinest/core` set. `KeycloakModule.forRoot({ registerGuards: true })` also protects every HTTP route. `forRoot` takes
`config`, a section that replaces the global one, and `forRootAsync` takes a factory that returns a section.

`KeycloakModule` is global. It provides and exports `KeycloakConfigSection`, `KeycloakPort` (backed by `KeycloakAdapter`), one provider per resource port (`OidcPort`, `UsersPort`, `SessionsPort`, `RolesPort`, `RoleMappingsPort`, `GroupsPort`, `RequiredActionsPort`, `ClientsPort`, `RealmsPort`, `AttackDetectionPort`), `KeycloakTokenExtractor`, `KeycloakAuthGuard` and `RolesGuard`. Each resource port resolves to the matching property of the `KeycloakPort` instance, in `forRoot`, `forRootAsync` and `forTesting` alike. With `registerGuards: true` both guards are registered as `APP_GUARD`, authentication first. Without it, use `@UseGuards(KeycloakAuthGuard, RolesGuard)` where needed.

Inject an abstract port, never the adapter, and take only the areas you use:

```ts
import { Injectable } from '@nestjs/common';
import { OidcPort, RoleMappingsPort, UsersPort } from '@archinest/keycloak';

@Injectable()
export class AccountRepository {
  constructor(
    private readonly users: UsersPort,
    private readonly roleMappings: RoleMappingsPort,
    private readonly oidc: OidcPort,
  ) {}

  async create(username: string, password: string, roles: string[]): Promise<string> {
    const userId = await this.users.create({ username, password, enabled: true });
    await this.roleMappings.assignRealmRoles(userId, roles);
    return userId;
  }

  async login(username: string, password: string): Promise<string> {
    return (await this.oidc.getToken(username, password)).accessToken;
  }
}
```

Inject `KeycloakPort` when you want every area behind one object: `keycloak.users.create(...)`, `keycloak.oidc.getToken(...)`.

## Guards and decorators

```ts
import { Controller, Get, Post } from '@nestjs/common';
import { AllRoles, CurrentUser, Public, Roles, Scopes } from '@archinest/keycloak';
import type { AuthenticatedUser } from '@archinest/keycloak';

@Controller('reports')
export class ReportController {
  @Get()
  list(@CurrentUser() user: AuthenticatedUser): string {
    return user.sub;
  }

  @Roles('admin', 'auditor')
  @Get('audit')
  audit(@CurrentUser('actorId') actorId: string): string {
    return actorId;
  }

  @AllRoles('admin', 'finance')
  @Get('ledger')
  ledger(): string[] {
    return [];
  }

  @Scopes('reports:write')
  @Post()
  create(): string {
    return 'created';
  }

  @Public()
  @Get('health')
  health(): string {
    return 'ok';
  }
}
```

| Decorator | Effect |
| --- | --- |
| `@Public()` | Skips authentication and role checks, on a handler or a class |
| `@Roles(...names)` | Requires any one of the roles |
| `@AllRoles(...names)` | Requires every role |
| `@Scopes(...names)` | Requires every scope |
| `@CurrentUser(property?)` | The `AuthenticatedUser` set by the guard, or one property of it |
| `@ResourceOwner({ resourceType, param, adminRoles? })` | Requires the subject to equal the path parameter `param`, or one of `adminRoles` |
| `@RequirePermissions(['orders', 'read'], ...)` | Requires every UMA permission, checked against Keycloak |
| `@RequireOrganization(required?)` | Overrides `KEYCLOAK__TOKEN_VALIDATION__REQUIRE_ORGANIZATION` for a handler or class |
| `@CurrentActor()` | The acting party: the outermost `act` claim, otherwise the subject |
| `@CurrentOwner()` | The owner of new resources: the selected organization, otherwise the user |

A role matches a realm role, or a role of the client named by `KEYCLOAK__CLIENT_ID`. Handler metadata overrides class metadata. The guard verifies the token and, unless `KEYCLOAK__TOKEN_VALIDATION__IS_REMOTE_ENABLED` is `false`, reads UserInfo, so a logged out token is refused; the token needs the `openid` scope for that. The subject must be a UUID. A missing or invalid token yields `UnauthenticatedError` (401); missing roles or scopes yield `PermissionDeniedError` (403) with the missing items in `details`.

`AuthenticatedUser` carries `sub`, `actorId` (the current actor of an `act` claim, otherwise `sub`), `actorChain`, `organizations`, `selectedOrganization`, `username`, `email`, `emailVerified`, `name`, `givenName`, `familyName`, `realmRoles`, `clientRoles` (by client id), `scopes`, `sessionId`, `authorizedParty`, `expiresAt` and the raw `claims`, with `hasRealmRole`, `hasClientRole`, `hasRole`, `hasAnyRole`, `hasAllRoles`, `hasScope` and `hasAllScopes`.

The guard reads `Authorization: Bearer <token>` through `BearerTokenExtractor`. Provide another subclass of `KeycloakTokenExtractor` through the `tokenExtractor` module option to read a cookie or another header. Only HTTP contexts are supported; other contexts are rejected rather than skipped.

### Organizations and ownership

When the token scope asks for organizations, `KeycloakAuthGuard` reads UserInfo and takes the `organization` claim from it, so access tokens can stay minimal. A request that names several organizations is rejected unless it asks for `organization:*`. `CurrentOwner` and `resolveOwner` from `@archinest/core` reject wildcard, incomplete and inconsistent organization contexts instead of falling back to the user.

Guards for other transports reuse the same checks: `assertResourceOwner`, `withOrganizationContext`, `authenticatedActor` and `authenticatedOwner` take an `AuthenticatedUser` and no request, and `OidcPort.checkPermissions` asks for one UMA permission.

UserInfo and permission lookups are cached for `REMOTE_CACHE_TTL_SECONDS` under a digest of the token; `KeycloakPort.clearAllCaches()` drops the cached keys and introspections, and `KeycloakRemoteCache.clear()` the lookups of the guards.

Code that a handler calls reads the caller without a parameter with `getAuthenticatedActor()`, `getAuthenticatedOwner()`, `getAuthenticatedActorAndOwner()` or `AuthContextManager.get()`. Other guards and pipes run before this context is set.

## Adapter

`KeycloakPort` is the contract: one readonly property per area, plus `check()`. `KeycloakAdapter` implements it over HTTP, `KeycloakMock` implements it in memory. Each property is an abstract resource port, also registered as its own provider.

| Property | Port | Methods |
| --- | --- | --- |
| `authzen` | `AuthzenPort` | `getConfiguration`, `evaluate`, `evaluateMany` |
| `oidc` | `OidcPort` | `getToken`, `getClientCredentialsToken`, `getTokenFromCode`, `refreshToken`, `exchangeToken`, `logout`, `revokeToken`, `introspectToken`, `getUserInfo`, `verifyToken`, `getJwks`, `getWellKnownConfiguration`, `getTokenInfo`, `getPublicKey`, `jwtBearerGrant`, `requestRpt`, `checkPermissions`, `checkPermissionsBatch` |
| `uma` | `UmaPort` | `createResource`, `getResource`, `updateResource`, `deleteResource`, `listResources`, `listResourceIds`, `createPolicy`, `updatePolicy`, `deletePolicy`, `queryPolicies`, `createPermissionTicket`, `permissionsCheck` |
| `attackDetection` | `AttackDetectionPort` | `getStatus`, `clear`, `clearAll` |
| `authenticationFlows` | `AuthenticationFlowsPort` | `create`, `copy`, `list`, `get`, `update`, `delete`, `listExecutions`, `getExecution`, `addExecution`, `addSubflow`, `createExecution`, `updateExecutions`, `deleteExecution`, `changeExecutionPriority` |
| `authenticators` | `AuthenticatorsPort` | `listProviders`, `listClientProviders`, `listFormActionProviders`, `listFormProviders`, `getPerClientConfigDescription`, `getConfigDescription`, `createConfig`, `getConfig`, `getExecutionConfig`, `updateConfig`, `deleteConfig` |
| `authorization` | `AuthorizationPort` | `getSettings`, `updateSettings`, `importConfig`, `evaluatePolicies`, `evaluatePermissions` |
| `authzResources` | `AuthzResourcesPort` | `create`, `list`, `listFiltered`, `search`, `get`, `update`, `delete`, `getAttributes`, `listPermissions`, `listScopes` |
| `authzScopes` | `AuthzScopesPort` | `create`, `list`, `listFiltered`, `search`, `get`, `update`, `delete`, `listPermissions`, `listResources` |
| `authzPermissions` | `AuthzPermissionsPort` | `createResourceBased`, `createScopeBased`, `list`, `listFiltered`, `search`, `getScopeBased`, `updateScopeBased`, `updateResourceBased`, `listProviders` |
| `authzPolicies` | `AuthzPoliciesPort` | `create`, `createRolePolicy`, `createClientPolicy`, `list`, `listFiltered`, `search`, `get`, `delete`, `listClientPolicies`, `listProviders`, `listAssociatedPolicies`, `listResources`, `listScopes` |
| `clientCertificates` | `ClientCertificatesPort` | `get`, `generate`, `download`, `generateAndDownload` |
| `clientInitialAccess` | `ClientInitialAccessPort` | `list`, `create`, `delete` |
| `clientRegistrationPolicy` | `ClientRegistrationPolicyPort` | `listProviders` |
| `clientEvaluation` | `ClientEvaluationPort` | `generateAccessToken`, `generateIdToken`, `generateUserinfo`, `generateSamlResponse`, `listProtocolMappers`, `listGrantedScopeRoles`, `listNotGrantedScopeRoles`, `getInstallationProvider` |
| `clients` | `ClientsPort` | `list`, `get`, `getByClientId`, `create`, `update`, `delete`, `getSecret`, `regenerateSecret`, `getServiceAccountUser`, `getRotatedSecret`, `invalidateRotatedSecret`, `regenerateRegistrationAccessToken`, `getManagementPermissions`, `updateManagementPermissions`, `registerNode`, `unregisterNode`, `testNodesAvailable`, `countSessions`, `countOfflineSessions`, `listUserSessions`, `listOfflineSessions`, `pushRevocation` |
| `clientScopes` | `ClientScopesPort` | `list`, `get`, `getByName`, `create`, `update`, `delete`, `listForClient`, `addToClient`, `removeFromClient`, `listRealmDefaults`, `addRealmDefault`, `removeRealmDefault` |
| `components` | `ComponentsPort` | `create`, `get`, `list`, `update`, `delete`, `getSubTypes` |
| `groups` | `GroupsPort` | `list`, `get`, `create`, `update`, `delete`, `listMembers`, `addUser`, `removeUser`, `listForUser`, `findSubgroup`, `getByPath`, `listChildren`, `count`, `getManagementPermissions`, `updateManagementPermissions` |
| `identityProviders` | `IdentityProvidersPort` | `list`, `get`, `create`, `update`, `delete`, `export`, `getManagementPermissions`, `updateManagementPermissions`, `listMapperTypes`, `listMappers`, `getMapper`, `createMapper`, `updateMapper`, `deleteMapper`, `reloadKeys`, `getProviderFactory`, `importConfig` |
| `organizationGroups` | `OrganizationGroupsPort` | `list`, `get`, `getByPath`, `create`, `update`, `delete`, `listChildren`, `createSubgroup`, `listMembers`, `addUser`, `removeUser`, `listForMember`, `listForIdentityProvider`, `getRoleMappings`, `listRealmRoles`, `listAvailableRealmRoles`, `listCompositeRealmRoles`, `assignRealmRoles`, `unassignRealmRoles`, `listClientRoles`, `listAvailableClientRoles`, `listCompositeClientRoles`, `assignClientRoles`, `unassignClientRoles` |
| `organizations` | `OrganizationsPort` | `list`, `count`, `get`, `create`, `update`, `delete`, `listForUser`, `listMembers`, `countMembers`, `getMember`, `addUser`, `removeUser`, `updateMemberMembershipType`, `listIdentityProviders`, `getIdentityProvider`, `addIdentityProvider`, `updateIdentityProvider`, `removeIdentityProvider`, `listInvitations`, `getInvitation`, `deleteInvitation`, `resendInvitation` |
| `protocolMappers` | `ProtocolMappersPort` | `list`, `listByProtocol`, `get`, `add`, `addMany`, `update`, `delete`, `addWithConfig`, `updateConfig`, `getConfig` |
| `clientPolicies` | `ClientPoliciesPort` | `getPolicies`, `updatePolicies`, `getProfiles`, `updateProfiles`, `getClientTypes`, `updateClientTypes` |
| `realmEvents` | `RealmEventsPort` | `list`, `clear`, `listAdmin`, `clearAdmin`, `getConfig`, `updateConfig` |
| `realms` | `RealmsPort` | `list`, `create`, `get`, `update`, `delete`, `getKeys`, `listKeys`, `getClientSessionStats`, `listCredentialRegistrators`, `listDefaultGroups`, `addDefaultGroup`, `removeDefaultGroup`, `listLocales`, `getLocalizationTexts`, `updateLocalizationTexts`, `deleteLocalization`, `deleteLocalizationText`, `logoutAll`, `pushRevocation`, `partialExport`, `partialImport`, `deleteSession`, `testSmtpConnection`, `getUsersManagementPermissions`, `updateUsersManagementPermissions` |
| `requiredActions` | `RequiredActionsPort` | `setForUser`, `addForUser`, `listProviders`, `updateProvider`, `executeActionsEmail`, `sendVerifyEmail`, `getProvider`, `deleteProvider`, `registerProvider`, `listUnregisteredProviders`, `raiseProviderPriority`, `lowerProviderPriority`, `getProviderConfig`, `updateProviderConfig`, `deleteProviderConfig`, `getProviderConfigDescription`, `sendPasswordResetEmail` |
| `roleMappings` | `RoleMappingsPort` | `getForUser`, `assignRealmRoles`, `unassignRealmRoles`, `assignClientRoles`, `unassignClientRoles`, `assignGroupRealmRoles`, `unassignGroupRealmRoles`, `getForGroup`, `assignGroupClientRoles`, `unassignGroupClientRoles`, `listUserRealmRoles`, `listUserClientRoles`, `listGroupRealmRoles`, `listGroupClientRoles` |
| `rolesById` | `RolesByIdPort` | `get`, `update`, `delete`, `listComposites`, `listRealmComposites`, `listClientComposites`, `addComposites`, `removeComposites`, `getManagementPermissions`, `updateManagementPermissions` |
| `roleComposites` | `RoleCompositesPort` | `listOfRealmRole`, `listRealmRolesOfRealmRole`, `listClientRolesOfRealmRole`, `addToRealmRole`, `addToRealmRoleByName`, `removeFromRealmRole`, `listOfClientRole`, `listRealmRolesOfClientRole`, `listClientRolesOfClientRole`, `addToClientRole`, `addToClientRoleByName`, `removeFromClientRole` |
| `roles` | `RolesPort` | `listRealm`, `listRealmFiltered`, `getRealm`, `createRealm`, `updateRealm`, `deleteRealm`, `listClient`, `getClient`, `createClient`, `updateClient`, `deleteClient`, `listUsersWithRealmRole`, `listGroupsWithRealmRole`, `listUsersWithClientRole`, `listGroupsWithClientRole`, `getRealmManagementPermissions`, `updateRealmManagementPermissions`, `getClientManagementPermissions`, `updateClientManagementPermissions`, `hasRole`, `hasAnyOfRoles`, `hasAllRoles` |
| `scopeMappings` | `ScopeMappingsPort` | `get`, `listRealmRoles`, `addRealmRoles`, `removeRealmRoles`, `listClientRoles`, `addClientRoles`, `removeClientRoles` |
| `sessions` | `SessionsPort` | `listForUser`, `logoutUser`, `delete`, `listForClient` |
| `users` | `UsersPort` | `create`, `get`, `getByUsername`, `getByEmail`, `search`, `count`, `update`, `delete`, `setEnabled`, `setPassword`, `listCredentials`, `deleteCredential`, `countGroups`, `moveCredentialToFirst`, `moveCredentialAfter`, `disableCredentialTypes`, `listConfiguredCredentialTypes`, `listConsents`, `revokeConsent`, `listFederatedIdentities`, `addFederatedIdentity`, `removeFederatedIdentity`, `listOfflineSessions`, `getUnmanagedAttributes`, `impersonate`, `getProfileConfig`, `updateProfileConfig`, `getProfileMetadata`, `enable`, `disable`, `resetPassword` |

`enable`, `disable` and `resetPassword` are helpers on `UsersPort`; `sendPasswordResetEmail` is a helper on `RequiredActionsPort`. They are implemented once on the abstract class and work on the adapter and the mock alike.

Two identifier conventions: methods that take a `clientId` (`roles.*Client`, `roleMappings.*ClientRoles`, `sessions.listForClient`) take the human readable id such as `orders-api` and resolve the internal uuid once, then cache it. `clients.get`, `update`, `delete`, `getSecret`, `regenerateSecret` and `getServiceAccountUser` take the internal uuid returned by `clients.create` and `clients.list`. Group membership in `users.create` takes group paths such as `/staff`.

Creation defaults: `realms.create`, `roles.createRealm`, `roles.createClient` and `clients.create` leave an existing object alone (`clients.create` returns its uuid); pass `false` as `skipExists` to get `UserAlreadyExistsError`, `ClientAlreadyExistsError`, `RoleAlreadyExistsError` or `RealmAlreadyExistsError`, all of them `KeycloakResourceExistsError`. `clients.create` makes an enabled OpenID Connect client, confidential with a service account unless you say otherwise. `groups.create` fails on an existing name unless `skipExists` is `true`, and `clientScopes.create` always does. Password, client credentials and code grants ask for the `openid` scope unless another scope is given.

`users.update`, `clients.update`, `groups.update` and `requiredActions.updateProvider` read the current representation and merge into it, so omitted fields are not lost.

### Token verification

`oidc.verifyToken(token, { audience?, remote? })` verifies the signature against the realm JWKS, then `exp`, `iss`, optional `aud` and that `typ` is `Bearer`, so ID and refresh tokens are not accepted as access tokens. Only asymmetric algorithms are accepted. The key set is cached for `JWKS_CACHE_TTL_SECONDS`, shared between concurrent callers, and refetched at most every `JWKS_MIN_REFETCH_SECONDS` when a token names an unknown `kid`. A JWKS endpoint that cannot be reached surfaces as `KeycloakUnavailableError`. With `remote: true` the token must also be active according to the introspection endpoint.

### Health

`keycloak.check()` never throws. It fetches the realm discovery document and returns `{ status: 'up' | 'down', latencyMs, issuer?, error? }`, ready to feed a Terminus indicator or a readiness route.

## Errors

Every failure becomes a core error with the transport failure kept as `cause`. Keycloak's own message is exposed only for 4xx responses; the core filter hides messages of 5xx errors.

| Situation | Error | Core base | Status |
| --- | --- | --- | --- |
| Bad user credentials, invalid refresh token or code | `KeycloakInvalidCredentialsError` | `UnauthenticatedError` | 401 |
| Invalid, wrong-type or inactive token | `KeycloakInvalidTokenError` | `UnauthenticatedError` | 401 |
| Expired token | `KeycloakTokenExpiredError` | `UnauthenticatedError` | 401 |
| No bearer token | `KeycloakMissingTokenError` | `UnauthenticatedError` | 401 |
| 403 from Keycloak, missing role or scope | `KeycloakInsufficientPermissionsError` | `PermissionDeniedError` | 403 |
| 404 | `KeycloakResourceNotFoundError` | `NotFoundError` | 404 |
| 409 on create | `KeycloakResourceExistsError` | `AlreadyExistsError` | 409 |
| 409 otherwise | `KeycloakConflictError` | `ConflictError` | 409 |
| Other 4xx, `invalid_request`, unknown audience | `KeycloakBadRequestError` | `InvalidArgumentError` | 400 |
| 429 | `KeycloakRateLimitedError` | `RateLimitExceededError` | 429 |
| 502, 503, 504, connection failure | `KeycloakUnavailableError` | `UnavailableError` | 503 |
| No answer within `TIMEOUT` | `KeycloakConnectionTimeoutError` | `KeycloakUnavailableError` | 504 |
| Password refused by the policy of the realm | `PasswordPolicyError` | `KeycloakBadRequestError` | 400 |
| Other 5xx, rejected application or admin client credentials | `KeycloakInternalError` | `InternalError` | 500 |

Each carries a stable `KEYCLOAK_*` code. All of these classes are exported from `@archinest/core`.

## Testing

`KeycloakMock` implements `KeycloakPort` in memory: one mock per resource over a shared store, and an ES256 key pair that signs real tokens, verified by the same verifier as production. Its client id is `test-client`. `KeycloakModule.forTesting()` puts it in place of the adapter.

The example also needs these development packages:

```bash
npm install --save-dev @nestjs/testing @nestjs/platform-express
```

```ts
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { KeycloakMock, KeycloakModule } from '@archinest/keycloak';

const moduleRef = await Test.createTestingModule({
  imports: [KeycloakModule.forTesting({ registerGuards: true })],
  controllers: [ReportController],
}).compile();
const app = moduleRef.createNestApplication();
await app.listen(0, '127.0.0.1');

const keycloak = moduleRef.get(KeycloakMock);
await keycloak.users.create({ username: 'alice', password: 'change-me' });
const token = await keycloak.issueToken({ username: 'alice', realmRoles: ['admin'] });

const response = await fetch(`${await app.getUrl()}/reports/audit`, {
  headers: { authorization: `Bearer ${token}` },
});
console.log(response.status);
await app.close();
```

`issueToken` accepts `sub`, `username`, `email`, `emailVerified`, `name`, `givenName`, `familyName`, `realmRoles`, `clientRoles`, `scopes`, `audience`, `clientId`, `sessionId`, `expiresInSeconds` (negative for an expired token), `omitSubject`, `issuer`, `type` and extra `claims`. `sentEmails` records action and verification emails. `setHealthy(false)` makes `check()` report down, and `reset()` empties the store. `forTesting` accepts a pre-built mock, a partial `config`, and the same `registerGuards` and `tokenExtractor` options.

## Auth utilities

`JwtUtils`, `PasswordUtils` and `TotpUtils` need no Keycloak server and are part of `@archinest/core`. They read the
`AUTH` section; see [Utils](https://syntaxarc.github.io/ArchiNest/tutorials/helpers/utils/).

## Keycloak setup notes

These are easy to miss on a real server.

- Realm-issued admin tokens must carry the `kc-admin-api` scope (Keycloak 26.x). Without it `/admin/realms/...` answers 401 even with every realm-management role. Add `kc-admin-api` to the admin client's default scopes. Tokens from `admin-cli` in the master realm get it automatically.
- Introspection requires the introspecting client to be in the token audience. Add an audience mapper for the application client, or introspect with the client the token was issued for.
- `oidc.getUserInfo` needs the `openid` scope on the token.
- Custom user attributes are dropped unless the realm's user profile enables unmanaged attributes.
- Standard token exchange needs `standard.token.exchange.enabled` on the requesting client, and the target audience must be available to the subject (for example through a client role of the target client).
- A user with pending required actions cannot use the password grant (`Account is not fully set up`).

## License

[MIT](https://github.com/SyntaxArc/ArchiNest/blob/master/LICENSE)
