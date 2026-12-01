import type { FilterOperationType } from '../../../models/types/filter-operation.type.js';
import type { SortOrderType } from '../../../models/types/sort-order.type.js';

export interface Filter {
  field: string;
  operation: FilterOperationType;
  value?: unknown;
}

export interface Sort {
  column: string;
  order?: SortOrderType;
}

export interface Pagination {
  page: number;
  pageSize: number;
}

export interface SearchQuery {
  filters?: readonly Filter[];
  sort?: readonly Sort[];
  pagination?: Pagination;
}

export interface SearchResult<T> {
  items: T[];
  totalCount: number;
  totalCountEstimated: boolean;
}

export const DEFAULT_MAX_ITEMS = 10000;
