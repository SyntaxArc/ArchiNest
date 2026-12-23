import type { ComponentQuery, KeycloakComponent, KeycloakComponentType } from './components.types.js';

export abstract class ComponentsPort {
  abstract create(component: KeycloakComponent): Promise<string>;
  abstract get(componentId: string): Promise<KeycloakComponent>;
  abstract list(query?: ComponentQuery): Promise<KeycloakComponent[]>;
  abstract update(componentId: string, component: KeycloakComponent): Promise<void>;
  abstract delete(componentId: string): Promise<void>;
  abstract getSubTypes(componentId: string, componentType: string): Promise<KeycloakComponentType[]>;
}
