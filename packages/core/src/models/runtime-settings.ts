import type { LanguageType } from './types/language.type.js';

export interface RuntimeSettings {
  readonly LANGUAGE?: LanguageType;
  readonly PAGINATION?: { readonly MAX_ITEMS: number };
}

let registered: RuntimeSettings | undefined;

export function useRuntimeSettings(settings: RuntimeSettings | undefined): void {
  registered = settings;
}

export function runtimeSettings(): RuntimeSettings | undefined {
  return registered;
}
