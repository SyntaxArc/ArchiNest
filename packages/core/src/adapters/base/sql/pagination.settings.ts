import { runtimeSettings } from '../../../models/runtime-settings.js';
import { DEFAULT_MAX_ITEMS } from './search.types.js';

export function maxPaginationItems(): number {
  return runtimeSettings()?.PAGINATION?.MAX_ITEMS ?? DEFAULT_MAX_ITEMS;
}
