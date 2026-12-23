export function packVector(vector: readonly number[]): Buffer {
  const blob = Buffer.alloc(vector.length * 4);
  vector.forEach((value, index) => blob.writeFloatLE(value, index * 4));
  return blob;
}

export function unpackVector(blob: Buffer, dim: number): number[] {
  return Array.from({ length: dim }, (_, index) => blob.readFloatLE(index * 4));
}
