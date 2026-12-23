import type { MockStore } from '../../mocks/mock-store.js';
import { AttackDetectionPort } from './attack-detection.port.js';
import type { BruteForceStatus } from './attack-detection.types.js';

export class AttackDetectionMock extends AttackDetectionPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async getStatus(userId: string): Promise<BruteForceStatus> {
    const user = this.store.requireUser(userId);
    return { numFailures: user.failures, disabled: false };
  }

  async clear(userId: string): Promise<void> {
    this.store.requireUser(userId).failures = 0;
  }

  async clearAll(): Promise<void> {
    for (const user of this.store.users.values()) user.failures = 0;
  }
}
