# @archinest/keycloak

Keycloak extra for ArchiNest. It mirrors ArchiPy's Keycloak adapter and its auth utilities: an adapter over Keycloak's OpenID Connect and admin REST endpoints, local JWT verification against the realm JWKS, Nest guards and decorators, an in-memory mock for tests, and JWT, password and TOTP helpers.

There is no Keycloak SDK. The adapter talks plain HTTP through `node:http` and `node:https`, and the only runtime dependency besides `@archinest/core` is `jose`.

## Install

```
npm install @archinest/keycloak @archinest/core
```

Peers: `@nestjs/common` and `@nestjs/core` 12, `reflect-metadata`, `rxjs`. Node 22 or newer. Verified against Keycloak 26.8.2.

## Configuration

`KeycloakConfigSection` follows the core section style. Add it to the application config and set it with `KEYCLOAK__FIELD` variables.

```ts
import { BaseConfig } from '@archinest/core';
import { AuthConfigSection, KeycloakConfigSection } from '@archinest/keycloak';

export class AppConfig extends BaseConfig {
  KEYCLOAK = new KeycloakConfigSection();
  AUTH = new AuthConfigSection();
}
```

```
KEYCLOAK__SERVER_URL=https://sso.example.com
KEYCLOAK__REALM=orders
KEYCLOAK__CLIENT_ID=orders-api
KEYCLOAK__CLIENT_SECRET=...
KEYCLOAK__ADMIN_REALM=orders
KEYCLOAK__ADMIN_CLIENT_ID=orders-admin
KEYCLOAK__ADMIN_CLIENT_SECRET=...
```

| Field | Default | Meaning |
| --- | --- | --- |
| `SERVER_URL` | `http://localhost:8080` | Base URL, without the `/auth` prefix of legacy servers unless you still use it |
| `REALM` | `master` | Realm the application authenticates against |
| `CLIENT_ID`, `CLIENT_SECRET` | empty | Client used for grants, logout, revoke and introspection. Leave the secret empty for a public client |
| `ADMIN_REALM` | `master` | Realm that issues the admin token |
| `ADMIN_CLIENT_ID` | `admin-cli` | Client used to obtain the admin token |
| `ADMIN_CLIENT_SECRET` | empty | Set for a service account (client credentials grant) |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | empty | Set for a user (password grant). Takes precedence over the secret |
| `VERIFY_SSL` | `true` | Verify the server certificate |
| `CA_FILE` | empty | PEM file trusted in addition to the system roots |
| `CLIENT_CERT_FILE`, `CLIENT_KEY_FILE` | empty | Mutual TLS. Set together |
| `TIMEOUT_SECONDS` | `10` | Per request timeout, fractions allowed |
| `MAX_RETRIES` | `1` | Extra attempts for GET requests on connection loss, timeouts and 502, 503, 504 |
| `JWKS_CACHE_TTL_SECONDS` | `3600` | How long the realm key set is cached |
| `JWKS_MIN_REFETCH_SECONDS` | `10` | Minimum gap between refetches triggered by an unknown `kid` |
| `TOKEN_LEEWAY_SECONDS` | `0` | Clock tolerance for `exp` and `nbf` |
| `VERIFY_ISSUER` | `true` | Enforce `iss` |
| `EXPECTED_ISSUER` | empty | Overrides the derived `SERVER_URL/realms/REALM`, for servers behind a different public hostname |
| `EXPECTED_AUDIENCE` | empty | Enforce `aud` when set |
| `REMOTE_INTROSPECTION` | `false` | Also introspect every verified token, so revoked sessions are rejected |
| `REMOTE_CACHE_TTL_SECONDS` | `0` | Cache active introspection results. Zero disables caching |

The admin token comes from the first of these that is configured: `ADMIN_USERNAME` (password grant in `ADMIN_REALM`), `ADMIN_CLIENT_SECRET` (client credentials in `ADMIN_REALM`), then the application client's own service account in `REALM`. It is cached until ten seconds before expiry, fetched once for concurrent callers, and refreshed once if the admin API answers 401.

## Module

```ts
KeycloakModule.forRoot({ config: buildConfig(AppConfig).KEYCLOAK, registerGuards: true })

KeycloakModule.forRootAsync({
  inject: [AppConfig],
  useFactory: (config: AppConfig) => config.KEYCLOAK,
  registerGuards: true,
})
```

`KeycloakModule` is global. It provides and exports `KeycloakConfigSection`, `KeycloakPort` (backed by `KeycloakAdapter`), `KeycloakTokenExtractor`, `KeycloakAuthGuard` and `RolesGuard`. With `registerGuards: true` both guards are registered as `APP_GUARD`, authentication first. Without it, use `@UseGuards(KeycloakAuthGuard, RolesGuard)` where needed.

Inject the abstract class, never the adapter:

```ts
@Injectable()
export class UserAdminAdapter {
  constructor(private readonly keycloak: KeycloakPort) {}
}
```

## Guards and decorators

```ts
@Controller('reports')
export class ReportController {
  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {}

  @Roles('admin', 'auditor')
  @Get('audit')
  audit(@CurrentUser('actorId') actorId: string) {}

  @AllRoles('admin', 'finance')
  @Get('ledger')
  ledger() {}

  @Scopes('reports:write')
  @Post()
  create() {}

  @Public()
  @Get('health')
  health() {}
}
```

| Decorator | Effect |
| --- | --- |
| `@Public()` | Skips authentication and role checks, on a handler or a class |
| `@Roles(...names)` | Requires any one of the roles |
| `@AllRoles(...names)` | Requires every role |
| `@Scopes(...names)` | Requires every scope |
| `@CurrentUser(property?)` | The `AuthenticatedUser` set by the guard, or one property of it |

A role matches a realm role, or a role of the client named by `KEYCLOAK__CLIENT_ID`. Handler metadata overrides class metadata. A missing or invalid token yields `UnauthenticatedError` (401); missing roles or scopes yield `PermissionDeniedError` (403) with the missing items in `details`.

`AuthenticatedUser` carries `sub`, `actorId` (equal to `sub`), `username`, `email`, `emailVerified`, `name`, `givenName`, `familyName`, `realmRoles`, `clientRoles` (by client id), `scopes`, `sessionId`, `authorizedParty`, `expiresAt` and the raw `claims`, with `hasRealmRole`, `hasClientRole`, `hasRole`, `hasAnyRole`, `hasAllRoles`, `hasScope` and `hasAllScopes`. Use `@CurrentUser('actorId')` where the starter reads the `x-actor-id` header.

The guard reads `Authorization: Bearer <token>` through `BearerTokenExtractor`. Provide another subclass of `KeycloakTokenExtractor` through the `tokenExtractor` module option to read a cookie or another header. Only HTTP contexts are supported; other contexts are rejected rather than skipped.

## Adapter

`KeycloakPort` is the contract. `KeycloakAdapter` implements it over HTTP, `KeycloakMock` implements it in memory.

OpenID: `getToken`, `getClientCredentialsToken`, `getTokenFromCode`, `refreshToken`, `exchangeToken`, `logout`, `revokeToken`, `introspectToken`, `getUserInfo`, `verifyToken`, `getJwks`, `getWellKnownConfiguration`, `check`.

Admin, grouped:

| Area | Methods |
| --- | --- |
| Users | `createUser`, `getUser`, `getUserByUsername`, `getUserByEmail`, `searchUsers`, `countUsers`, `updateUser`, `deleteUser`, `setUserEnabled`, `enableUser`, `disableUser`, `setPassword`, `resetPassword`, `getUserCredentials`, `deleteUserCredential` |
| Sessions | `getUserSessions`, `logoutUser`, `deleteSession`, `getClientSessions` |
| Realm roles | `listRealmRoles`, `getRealmRole`, `createRealmRole`, `deleteRealmRole` |
| Client roles | `listClientRoles`, `createClientRole`, `deleteClientRole` |
| Role mappings | `getUserRoles`, `assignRealmRoles`, `unassignRealmRoles`, `assignClientRoles`, `unassignClientRoles` |
| Groups | `listGroups`, `getGroup`, `createGroup`, `updateGroup`, `deleteGroup`, `getGroupMembers`, `addUserToGroup`, `removeUserFromGroup`, `getUserGroups`, `assignGroupRealmRoles`, `unassignGroupRealmRoles` |
| Required actions | `setRequiredActions`, `addRequiredActions`, `listRequiredActionProviders`, `updateRequiredActionProvider` |
| Email actions | `executeActionsEmail`, `sendPasswordResetEmail`, `sendVerifyEmail` |
| Clients | `listClients`, `getClient`, `getClientByClientId`, `createClient`, `updateClient`, `deleteClient`, `getClientSecret`, `regenerateClientSecret`, `getServiceAccountUser` |
| Realm | `getRealm`, `updateRealm`, `getRealmKeys`, `getBruteForceStatus`, `clearBruteForce` |

Two identifier conventions: methods that take a `clientId` (client roles, role mappings, client sessions) take the human readable id such as `orders-api` and resolve the internal uuid once, then cache it. Methods named `getClient`, `updateClient`, `deleteClient`, `getClientSecret`, `regenerateClientSecret` and `getServiceAccountUser` take the internal uuid returned by `createClient` and `listClients`. Group membership in `createUser` takes group paths such as `/staff`.

`updateUser`, `updateClient`, `updateGroup` and `updateRequiredActionProvider` read the current representation and merge into it, so omitted fields are not lost.

### Token verification

`verifyToken(token, { audience?, remote? })` verifies the signature against the realm JWKS, then `exp`, `iss`, optional `aud` and that `typ` is `Bearer`, so ID and refresh tokens are not accepted as access tokens. Only asymmetric algorithms are accepted. The key set is cached for `JWKS_CACHE_TTL_SECONDS`, shared between concurrent callers, and refetched at most every `JWKS_MIN_REFETCH_SECONDS` when a token names an unknown `kid`. A JWKS endpoint that cannot be reached surfaces as `KeycloakUnavailableError`. With `remote: true`, or `REMOTE_INTROSPECTION`, the token must also be active according to the introspection endpoint.

### Health

`check()` never throws. It fetches the realm discovery document and returns `{ status: 'up' | 'down', latencyMs, issuer?, error? }`, ready to feed a Terminus indicator or a readiness route.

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
| 429 | `KeycloakRateLimitedError` | `InternalError` | 500 |
| 502, 503, 504, connection failure, timeout | `KeycloakUnavailableError` | `InternalError` | 500 |
| Other 5xx, rejected application or admin client credentials | `KeycloakInternalError` | `InternalError` | 500 |

Each carries a stable `KEYCLOAK_*` code. The last three are 500 because core has no 429 or 503 error.

## Testing

`KeycloakMock` implements `KeycloakPort` in memory: users with passwords, realm and client roles, groups, sessions, required actions, clients, and an ES256 key pair that signs real tokens, verified by the same verifier as production.

```ts
const moduleRef = await Test.createTestingModule({
  imports: [KeycloakModule.forTesting({ registerGuards: true }), AppModule],
}).compile();

const keycloak = moduleRef.get(KeycloakMock);
const token = await keycloak.issueToken({ sub: 'user-1', username: 'alice', realmRoles: ['admin'] });

await request(app.getHttpServer()).get('/reports/audit').set('authorization', `Bearer ${token}`).expect(200);
```

`issueToken` accepts `sub`, `username`, `email`, `realmRoles`, `clientRoles`, `scopes`, `audience`, `expiresInSeconds` (negative for an expired token), `issuer`, `type` and extra `claims`. `sentEmails` records action and verification emails. `setHealthy(false)` makes `check()` report down. `forTesting` accepts a pre-built mock and the same `registerGuards` and `tokenExtractor` options.

## Auth utilities

Plain classes, constructed from `AuthConfigSection` (`AUTH__*`).

| Class | Methods |
| --- | --- |
| `JwtUtils` | `createToken`, `createAccessToken`, `createRefreshToken`, `decodeToken`, `verifyAccessToken`, `verifyRefreshToken`, `extractUserUuid`, `getTokenExpiry`. HS256 with `AUTH__JWT_SECRET_KEY`; access and refresh tokens are not interchangeable |
| `PasswordUtils` | `hashPassword`, `verifyPassword`, `unmetRequirements`, `validatePassword`, `validatePasswordHistory`, `generatePassword`. scrypt, self-describing hashes, policy from `AUTH__PASSWORD_*` |
| `TotpUtils` | `generateSecretKey`, `generateTotp`, `verifyTotp`, `provisioningUri`. RFC 6238, SHA-1, constant-time comparison, drift window |

They throw `InvalidTokenError`, `TokenExpiredError` and `InvalidPasswordError` (400, with the unmet `requirements` in `details`). Register them as providers where needed: `{ provide: JwtUtils, useFactory: (c: AppConfig) => new JwtUtils(c.AUTH), inject: [AppConfig] }`.

## Keycloak setup notes

These were found against a real server and are easy to miss.

- Realm-issued admin tokens must carry the `kc-admin-api` scope (Keycloak 26.x). Without it `/admin/realms/...` answers 401 even with every realm-management role. Add `kc-admin-api` to the admin client's default scopes. Tokens from `admin-cli` in the master realm get it automatically.
- Introspection requires the introspecting client to be in the token audience. Add an audience mapper for the application client, or introspect with the client the token was issued for.
- `getUserInfo` needs the `openid` scope on the token.
- Custom user attributes are dropped unless the realm's user profile enables unmanaged attributes.
- Standard token exchange needs `standard.token.exchange.enabled` on the requesting client, and the target audience must be available to the subject (for example through a client role of the target client).
- A user with pending required actions cannot use the password grant (`Account is not fully set up`).

## Tests

`npm test` runs the unit suites. They use a local HTTP server that stands in for Keycloak, a throwaway TLS server for the certificate options, and `KeycloakMock`.

The integration suite runs against a real Keycloak and is skipped unless `ARCHINEST_TEST_KEYCLOAK_URL` is set. The realm import lives in `test/fixtures/realm.json`.

```
docker run -d --rm --name archinest-kc -p 18080:8080 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  -v "$PWD/packages/keycloak/test/fixtures/realm.json:/opt/keycloak/data/import/realm.json:ro" \
  quay.io/keycloak/keycloak:26.8.2 start-dev --import-realm --http-enabled=true
ARCHINEST_TEST_KEYCLOAK_URL=http://localhost:18080 npm run test:integration:keycloak
docker stop archinest-kc
```
