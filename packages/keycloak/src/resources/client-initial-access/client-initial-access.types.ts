export interface ClientInitialAccess {
  id?: string;
  token?: string;
  timestamp?: number;
  expiration?: number;
  count?: number;
  remainingCount?: number;
}

export interface ClientInitialAccessInput {
  expiration?: number;
  count?: number;
  webOrigins?: string[];
}
