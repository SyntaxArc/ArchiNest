import { DEFAULT_MAX_ITEMS } from '../../adapters/base/sql/search.types.js';

export class PaginationConfigSection {
  MAX_ITEMS = DEFAULT_MAX_ITEMS;

  validate(): string[] {
    return Number.isInteger(this.MAX_ITEMS) && this.MAX_ITEMS >= 1 ? [] : ['PAGINATION__MAX_ITEMS must be a positive integer'];
  }
}
