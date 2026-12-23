import type { ComponentTypeProperty } from '../components/components.types.js';

export interface AuthenticatorProvider {
  id?: string;
  displayName?: string;
  description?: string;
}

export interface AuthenticatorConfig {
  id?: string;
  alias?: string;
  config?: Record<string, string>;
}

export interface AuthenticatorConfigInfo {
  name?: string;
  providerId?: string;
  helpText?: string;
  properties?: ComponentTypeProperty[];
}
