import type { BruteForceStatus } from './attack-detection.types.js';

export abstract class AttackDetectionPort {
  abstract getStatus(userId: string): Promise<BruteForceStatus>;
  abstract clear(userId: string): Promise<void>;
  abstract clearAll(): Promise<void>;
}
