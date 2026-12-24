export interface SetOptions {
  ex?: number;
  px?: number;
  exat?: number;
  pxat?: number;
  nx?: boolean;
  xx?: boolean;
  keepTtl?: boolean;
  get?: boolean;
}

export interface BitRangeOptions {
  unit?: 'BYTE' | 'BIT';
  limit?: number;
  zeros?: boolean;
}

export interface IncrExOptions {
  byInt?: number;
  byFloat?: number;
  lBound?: number;
  uBound?: number;
  saturate?: boolean;
  ex?: number;
  px?: number;
  exat?: number;
  pxat?: number;
  persist?: boolean;
  enx?: boolean;
}

export type IncrExResult = [value: number, applied: number];
