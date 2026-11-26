export interface BruteForceStatus {
  numFailures: number;
  disabled: boolean;
  lastIPFailure?: string;
  lastFailure?: number;
  [key: string]: unknown;
}
