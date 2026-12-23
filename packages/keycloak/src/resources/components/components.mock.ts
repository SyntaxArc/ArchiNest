import { randomUUID } from 'node:crypto';
import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { ComponentsPort } from './components.port.js';
import type { ComponentQuery, KeycloakComponent, KeycloakComponentType } from './components.types.js';

export class ComponentsMock extends ComponentsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(component: KeycloakComponent): Promise<string> {
    const id: string = randomUUID();
    this.store.component.components.set(id, { parentId: this.store.realm, ...structuredClone(component), id });
    return id;
  }

  async get(componentId: string): Promise<KeycloakComponent> {
    return structuredClone(this.require(componentId));
  }

  async list(query: ComponentQuery = {}): Promise<KeycloakComponent[]> {
    const found = [...this.store.component.components.values()].filter(
      (component) =>
        (query.name === undefined || component.name === query.name) &&
        (query.parent === undefined || component.parentId === query.parent) &&
        (query.type === undefined || component.providerType === query.type),
    );
    return structuredClone(found);
  }

  async update(componentId: string, component: KeycloakComponent): Promise<void> {
    const current = this.require(componentId);
    this.store.component.components.set(componentId, { ...current, ...structuredClone(component), id: componentId });
  }

  async delete(componentId: string): Promise<void> {
    this.require(componentId);
    this.store.component.components.delete(componentId);
  }

  async getSubTypes(componentId: string, _componentType: string): Promise<KeycloakComponentType[]> {
    this.require(componentId);
    return [];
  }

  private require(componentId: string): KeycloakComponent {
    const component = this.store.component.components.get(componentId);
    if (component === undefined) throw new KeycloakResourceNotFoundError({ componentId });
    return component;
  }
}
