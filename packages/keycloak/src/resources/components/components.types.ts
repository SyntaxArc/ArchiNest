export interface KeycloakComponent {
  id?: string;
  name?: string;
  providerId?: string;
  providerType?: string;
  parentId?: string;
  subType?: string;
  config?: Record<string, unknown>;
}

export interface ComponentTypeProperty {
  name?: string;
  label?: string;
  helpText?: string;
  type?: string;
  defaultValue?: unknown;
  options?: string[];
  secret?: boolean;
  required?: boolean;
}

export interface KeycloakComponentType {
  id?: string;
  helpText?: string;
  properties?: ComponentTypeProperty[];
  clientProperties?: ComponentTypeProperty[];
  metadata?: Record<string, unknown>;
}

export interface ComponentQuery {
  name?: string;
  parent?: string;
  type?: string;
}
