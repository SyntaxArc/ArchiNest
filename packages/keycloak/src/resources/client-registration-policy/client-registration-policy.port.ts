import type { KeycloakComponentType } from '../components/components.types.js';

export abstract class ClientRegistrationPolicyPort {
  abstract listProviders(): Promise<KeycloakComponentType[]>;
}
