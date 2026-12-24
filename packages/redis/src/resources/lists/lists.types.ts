export type ListSide = 'LEFT' | 'RIGHT';

export interface ListBatch {
  count: number;
  ordering: 'OBO' | 'BULK';
  exactly?: boolean;
}
