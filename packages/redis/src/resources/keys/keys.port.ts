import type { ScanOptions, ScanPage } from '../../ports/redis.types.js';
import type { BlessFlag, TypeName } from './keys.types.js';

export abstract class KeysPort {
  abstract exists(...keys: string[]): Promise<number>;
  abstract delete(...keys: string[]): Promise<number>;
  abstract unlink(...keys: string[]): Promise<number>;
  abstract keys(pattern?: string): Promise<string[]>;
  abstract type(key: string): Promise<TypeName>;
  abstract ttl(key: string): Promise<number>;
  abstract pttl(key: string): Promise<number>;
  abstract expire(key: string, seconds: number): Promise<boolean>;
  abstract pexpire(key: string, milliseconds: number): Promise<boolean>;
  abstract persist(key: string): Promise<boolean>;
  abstract scan(cursor?: string, options?: ScanOptions): Promise<ScanPage>;
  abstract scanIter(options?: ScanOptions): AsyncIterable<string>;
  abstract deleteIfEquals(key: string, value: string): Promise<boolean>;
  abstract pexpireIfEquals(key: string, value: string, milliseconds: number): Promise<boolean>;
  abstract blessGet(key: string): Promise<string[]>;
  abstract blessSet(key: string, flag: BlessFlag): Promise<number>;
  abstract blessClear(key: string, flag: BlessFlag): Promise<number>;
  abstract blessScan(cursor: string, flag: BlessFlag, options?: { count?: number }): Promise<ScanPage>;
}
