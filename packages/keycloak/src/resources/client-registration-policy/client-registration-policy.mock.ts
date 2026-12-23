import type { KeycloakComponentType } from '../components/components.types.js';
import { ClientRegistrationPolicyPort } from './client-registration-policy.port.js';

export class ClientRegistrationPolicyMock extends ClientRegistrationPolicyPort {
  async listProviders(): Promise<KeycloakComponentType[]> {
    return ['trusted-hosts', 'consent-required', 'scope', 'max-clients'].map((id) => ({ id, properties: [] }));
  }
}
