import type { SearchResultDto } from '@archinest/core';

export interface TimedSearchResult extends SearchResultDto {
  durationMs: number;
}

export interface SearchCommandOptions {
  readonly extraArguments?: (string | number)[];
}

export interface HybridReducer {
  readonly name: string;
  readonly args?: string[];
  readonly as?: string;
}

export interface HybridGroupBy {
  readonly fields: string[];
  readonly reducers?: HybridReducer[];
}

export interface HybridPostProcessing {
  readonly groupBy?: HybridGroupBy;
  readonly apply?: Record<string, string>;
  readonly filter?: string;
}

export interface HybridCursorOptions {
  readonly count?: number;
  readonly maxIdleMs?: number;
}

export interface HybridSearchOptions {
  readonly postProcessing?: HybridPostProcessing;
  readonly cursor?: HybridCursorOptions;
}

export interface HybridCursorResult {
  searchCursorId: number;
  vsimCursorId: number;
}
