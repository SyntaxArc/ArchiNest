export interface SearchHitDto {
  docId: string;
  score?: number;
  fields: Record<string, string | Buffer>;
}

export interface SearchResultDto {
  total: number;
  hits: SearchHitDto[];
  warnings: string[];
}

export interface AggregationResult {
  total: number;
  rows: Record<string, unknown>[];
}
