import { DEFAULT_MAX_ITEMS } from './search.types.js';

export interface PaginationSettings {
  readonly MAX_ITEMS: number;
}

let registered: PaginationSettings | undefined;

export function usePaginationSettings(settings: PaginationSettings | undefined): void {
  registered = settings;
}

export function maxPaginationItems(): number {
  return registered?.MAX_ITEMS ?? DEFAULT_MAX_ITEMS;
}
