import type {
  KeycloakIdentityProvider,
  KeycloakIdentityProviderMapper,
} from '../../resources/identity-providers/identity-providers.types.js';
import type { ManagementPermission } from '../../resources/shared/management-permission.types.js';

export interface MockIdentityProvider {
  representation: KeycloakIdentityProvider;
  mappers: Map<string, KeycloakIdentityProviderMapper>;
  permissions: ManagementPermission;
}

export class IdentityState {
  readonly providers = new Map<string, MockIdentityProvider>();

  clear(): void {
    this.providers.clear();
  }
}
