export enum Role {
  Admin = 'admin',
  User = 'user',
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresIn: number;
}
