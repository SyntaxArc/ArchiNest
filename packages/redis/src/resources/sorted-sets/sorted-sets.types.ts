export interface ScoredMember {
  member: string;
  score: number;
}

export interface ZAddOptions {
  nx?: boolean;
  xx?: boolean;
  gt?: boolean;
  lt?: boolean;
  ch?: boolean;
}

export type ZAggregate = 'SUM' | 'MIN' | 'MAX';

export interface ZRangeOptions {
  desc?: boolean;
  byScore?: boolean;
  byLex?: boolean;
  offset?: number;
  count?: number;
  withScores?: boolean;
}

export interface ZCombineOptions {
  aggregate?: ZAggregate;
  withScores?: boolean;
}

export type ZRangeResult<O extends { withScores?: boolean }> = O extends { withScores: true }
  ? ScoredMember[]
  : string[];

export type ZBound = number | string;
