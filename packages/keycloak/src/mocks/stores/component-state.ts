import { randomUUID } from 'node:crypto';
import type { KeycloakComponent } from '../../resources/components/components.types.js';

export class ComponentState {
  readonly components = new Map<string, KeycloakComponent>();

  constructor(private readonly realm: string) {
    this.clear();
  }

  clear(): void {
    this.components.clear();
    for (const providerId of ['rsa-generated', 'aes-generated', 'hmac-generated']) {
      const id: string = randomUUID();
      this.components.set(id, {
        id,
        name: providerId,
        providerId,
        providerType: 'org.keycloak.keys.KeyProvider',
        parentId: this.realm,
        config: {},
      });
    }
  }
}
