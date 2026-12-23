import { adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import type { KeycloakComponentType } from '../components/components.types.js';
import { ClientRegistrationPolicyPort } from './client-registration-policy.port.js';

export class ClientRegistrationPolicyAdapter extends ClientRegistrationPolicyPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  listProviders(): Promise<KeycloakComponentType[]> {
    return adminList(this.connection, '/client-registration-policy/providers');
  }
}
