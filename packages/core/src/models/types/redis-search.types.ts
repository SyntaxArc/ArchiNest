export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export enum VectorDistanceMetric {
  Cosine = 'COSINE',
  L2 = 'L2',
  InnerProduct = 'IP',
}

export enum VectorAlgorithm {
  Flat = 'FLAT',
  Hnsw = 'HNSW',
  SvsVamana = 'SVS-VAMANA',
}

export enum VectorType {
  BFloat16 = 'BFLOAT16',
  Float16 = 'FLOAT16',
  Float32 = 'FLOAT32',
  Float64 = 'FLOAT64',
  Int8 = 'INT8',
  UInt8 = 'UINT8',
}

export enum VectorCompression {
  Lvq8 = 'LVQ8',
  Lvq4 = 'LVQ4',
  Lvq4x4 = 'LVQ4x4',
  Lvq4x8 = 'LVQ4x8',
  LeanVec4x8 = 'LeanVec4x8',
  LeanVec8x8 = 'LeanVec8x8',
}

export enum VectorHybridPolicy {
  Batches = 'BATCHES',
  AdhocBf = 'ADHOC_BF',
}

export enum UseSearchHistory {
  Off = 'OFF',
  On = 'ON',
  Auto = 'AUTO',
}

export enum RedisIndexType {
  Hash = 'HASH',
  Json = 'JSON',
}
