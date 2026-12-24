export interface SetAddExpiryOptions {
  ex?: number;
  px?: number;
  exat?: number;
  pxat?: number;
  keepTtl?: boolean;
  mnx?: boolean;
  mxx?: boolean;
}

export interface MemberExpireOptions {
  nx?: boolean;
  xx?: boolean;
  gt?: boolean;
  lt?: boolean;
}

export interface SetCardOptions {
  limit?: number;
}

export interface SetUnionCardOptions extends SetCardOptions {
  approx?: boolean;
}
