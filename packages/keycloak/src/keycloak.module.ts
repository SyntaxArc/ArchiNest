import { GLOBAL_CONFIG, KeycloakConfigSection, resolveConfig } from '@archinest/core';
import type { BaseConfig } from '@archinest/core';
import { Global, Module } from '@nestjs/common';
import type {
  DynamicModule,
  InjectionToken,
  ModuleMetadata,
  OptionalFactoryDependency,
  Provider,
  Type,
} from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { KeycloakAdapter } from './adapters/keycloak.adapter.js';
import { KeycloakMock } from './mocks/keycloak.mock.js';
import { AuthContextInterceptor } from './nest/auth-context.js';
import { KeycloakRemoteCache } from './nest/remote-cache.js';
import { KeycloakAuthGuard } from './nest/keycloak-auth.guard.js';
import { RolesGuard } from './nest/roles.guard.js';
import { BearerTokenExtractor, KeycloakTokenExtractor } from './nest/token-extractor.js';
import { KeycloakPort } from './ports/keycloak.port.js';
import { OidcPort } from './protocols/oidc/oidc.port.js';
import { RolesByIdPort } from './resources/roles-by-id/roles-by-id.port.js';
import { ClientScopesPort } from './resources/client-scopes/client-scopes.port.js';
import { ProtocolMappersPort } from './resources/protocol-mappers/protocol-mappers.port.js';
import { ScopeMappingsPort } from './resources/scope-mappings/scope-mappings.port.js';
import { AuthorizationPort } from './resources/authorization/authorization.port.js';
import { AuthzResourcesPort } from './resources/authorization-objects/authz-resources.port.js';
import { AuthzScopesPort } from './resources/authorization-objects/authz-scopes.port.js';
import { AuthzPoliciesPort } from './resources/authorization-policies/authz-policies.port.js';
import { AuthzPermissionsPort } from './resources/authorization-policies/authz-permissions.port.js';
import { ComponentsPort } from './resources/components/components.port.js';
import { UmaPort } from './protocols/uma/uma.port.js';
import { AuthzenPort } from './protocols/authzen/authzen.port.js';
import { AuthenticationFlowsPort } from './resources/authentication-flows/authentication-flows.port.js';
import { AuthenticatorsPort } from './resources/authenticators/authenticators.port.js';
import { ClientCertificatesPort } from './resources/client-certificates/client-certificates.port.js';
import { ClientInitialAccessPort } from './resources/client-initial-access/client-initial-access.port.js';
import { ClientRegistrationPolicyPort } from './resources/client-registration-policy/client-registration-policy.port.js';
import { AttackDetectionPort } from './resources/attack-detection/attack-detection.port.js';
import { ClientEvaluationPort } from './resources/clients/client-evaluation.port.js';
import { ClientsPort } from './resources/clients/clients.port.js';
import { GroupsPort } from './resources/groups/groups.port.js';
import { IdentityProvidersPort } from './resources/identity-providers/identity-providers.port.js';
import { OrganizationGroupsPort } from './resources/organizations/organization-groups.port.js';
import { OrganizationsPort } from './resources/organizations/organizations.port.js';
import { ClientPoliciesPort } from './resources/realms/client-policies.port.js';
import { RealmEventsPort } from './resources/realms/realm-events.port.js';
import { RealmsPort } from './resources/realms/realms.port.js';
import { RequiredActionsPort } from './resources/required-actions/required-actions.port.js';
import { RoleMappingsPort } from './resources/role-mappings/role-mappings.port.js';
import { RoleCompositesPort } from './resources/roles/role-composites.port.js';
import { RolesPort } from './resources/roles/roles.port.js';
import { SessionsPort } from './resources/sessions/sessions.port.js';
import { UsersPort } from './resources/users/users.port.js';

export interface KeycloakModuleOptions {
  config?: KeycloakConfigSection;
  registerGuards?: boolean;
  tokenExtractor?: Type<KeycloakTokenExtractor>;
}

export interface KeycloakModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  inject?: (InjectionToken | OptionalFactoryDependency)[];
  useFactory: (...args: any[]) => KeycloakConfigSection | Promise<KeycloakConfigSection>;
  registerGuards?: boolean;
  tokenExtractor?: Type<KeycloakTokenExtractor>;
}

export interface KeycloakTestingModuleOptions {
  mock?: KeycloakMock;
  config?: Partial<KeycloakConfigSection>;
  registerGuards?: boolean;
  tokenExtractor?: Type<KeycloakTokenExtractor>;
}

const KEYCLOAK_OPTIONS = Symbol('ARCHINEST_KEYCLOAK_OPTIONS');

const RESOURCE_PORTS = [
  [OidcPort, 'oidc'],
  [UsersPort, 'users'],
  [SessionsPort, 'sessions'],
  [RolesPort, 'roles'],
  [RoleCompositesPort, 'roleComposites'],
  [RoleMappingsPort, 'roleMappings'],
  [GroupsPort, 'groups'],
  [RequiredActionsPort, 'requiredActions'],
  [ClientsPort, 'clients'],
  [ClientEvaluationPort, 'clientEvaluation'],
  [RealmsPort, 'realms'],
  [RealmEventsPort, 'realmEvents'],
  [ClientPoliciesPort, 'clientPolicies'],
  [AttackDetectionPort, 'attackDetection'],
  [OrganizationsPort, 'organizations'],
  [OrganizationGroupsPort, 'organizationGroups'],
  [IdentityProvidersPort, 'identityProviders'],
  [RolesByIdPort, 'rolesById'],
  [ClientScopesPort, 'clientScopes'],
  [ProtocolMappersPort, 'protocolMappers'],
  [ScopeMappingsPort, 'scopeMappings'],
  [AuthorizationPort, 'authorization'],
  [AuthzResourcesPort, 'authzResources'],
  [AuthzScopesPort, 'authzScopes'],
  [AuthzPoliciesPort, 'authzPolicies'],
  [AuthzPermissionsPort, 'authzPermissions'],
  [ComponentsPort, 'components'],
  [UmaPort, 'uma'],
  [AuthzenPort, 'authzen'],
  [AuthenticationFlowsPort, 'authenticationFlows'],
  [AuthenticatorsPort, 'authenticators'],
  [ClientCertificatesPort, 'clientCertificates'],
  [ClientInitialAccessPort, 'clientInitialAccess'],
  [ClientRegistrationPolicyPort, 'clientRegistrationPolicy'],
] as const;

const RESOURCE_TOKENS = RESOURCE_PORTS.map(([port]) => port);

function resourceProviders(): Provider[] {
  return RESOURCE_PORTS.map(([port, property]) => ({
    provide: port,
    useFactory: (keycloak: KeycloakPort) => keycloak[property],
    inject: [KeycloakPort],
  }));
}

const GUARDS = [KeycloakRemoteCache, KeycloakAuthGuard, RolesGuard];

const EXPORTS = [KeycloakConfigSection, KeycloakPort, ...RESOURCE_TOKENS, KeycloakTokenExtractor, ...GUARDS];

function optionalProviders({ registerGuards, tokenExtractor }: Omit<KeycloakModuleOptions, 'config'>): Provider[] {
  const providers: Provider[] = [];
  if (tokenExtractor !== undefined) providers.push({ provide: KeycloakTokenExtractor, useClass: tokenExtractor });
  if (registerGuards === true) {
    providers.push({ provide: APP_GUARD, useClass: KeycloakAuthGuard }, { provide: APP_GUARD, useClass: RolesGuard });
  }
  return providers;
}

@Global()
@Module({
  providers: [
    { provide: KEYCLOAK_OPTIONS, useValue: {} },
    {
      provide: KeycloakConfigSection,
      useFactory: (options: KeycloakModuleOptions, config?: BaseConfig) => options.config ?? resolveConfig(config).KEYCLOAK,
      inject: [KEYCLOAK_OPTIONS, GLOBAL_CONFIG],
    },
    {
      provide: KeycloakPort,
      useFactory: (config: KeycloakConfigSection) => new KeycloakAdapter(config),
      inject: [KeycloakConfigSection],
    },
    ...resourceProviders(),
    { provide: KeycloakTokenExtractor, useClass: BearerTokenExtractor },
    { provide: APP_INTERCEPTOR, useClass: AuthContextInterceptor },
    ...GUARDS,
  ],
  exports: EXPORTS,
})
export class KeycloakModule {
  static forRoot(options: KeycloakModuleOptions = {}): DynamicModule {
    return {
      module: KeycloakModule,
      providers: [{ provide: KEYCLOAK_OPTIONS, useValue: options }, ...optionalProviders(options)],
    };
  }

  static forRootAsync({ imports, inject, useFactory, ...options }: KeycloakModuleAsyncOptions): DynamicModule {
    return {
      module: KeycloakModule,
      imports: imports ?? [],
      providers: [
        {
          provide: KEYCLOAK_OPTIONS,
          useFactory: async (...args: unknown[]) => ({ config: await useFactory(...args) }),
          inject: inject ?? [],
        },
        ...optionalProviders(options),
      ],
    };
  }

  static forTesting(options: KeycloakTestingModuleOptions = {}): DynamicModule {
    const mock = options.mock ?? new KeycloakMock();
    const config = Object.assign(new KeycloakConfigSection(), { CLIENT_ID: mock.clientId }, options.config);
    return {
      module: KeycloakModule,
      providers: [
        { provide: KeycloakConfigSection, useValue: config },
        { provide: KeycloakMock, useValue: mock },
        { provide: KeycloakPort, useExisting: KeycloakMock },
        ...optionalProviders(options),
      ],
      exports: [KeycloakMock],
    };
  }
}
