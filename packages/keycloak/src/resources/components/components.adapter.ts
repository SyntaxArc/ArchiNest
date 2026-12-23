import { adminCreate, adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { ComponentsPort } from './components.port.js';
import type { ComponentQuery, KeycloakComponent, KeycloakComponentType } from './components.types.js';

export class ComponentsAdapter extends ComponentsPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  create(component: KeycloakComponent): Promise<string> {
    return adminCreate(this.connection, '/components', component);
  }

  get(componentId: string): Promise<KeycloakComponent> {
    return adminGet(this.connection, `/components/${segment(componentId)}`);
  }

  list(query: ComponentQuery = {}): Promise<KeycloakComponent[]> {
    return adminList(this.connection, '/components', query);
  }

  async update(componentId: string, component: KeycloakComponent): Promise<void> {
    await this.connection.admin('PUT', `/components/${segment(componentId)}`, { json: component });
  }

  async delete(componentId: string): Promise<void> {
    await this.connection.admin('DELETE', `/components/${segment(componentId)}`);
  }

  getSubTypes(componentId: string, componentType: string): Promise<KeycloakComponentType[]> {
    const path = `/components/${segment(componentId)}/sub-component-types`;
    return adminList(this.connection, path, { type: componentType });
  }
}
