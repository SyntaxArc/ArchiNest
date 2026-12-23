import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { AttackDetectionPort } from './attack-detection.port.js';
import type { BruteForceStatus } from './attack-detection.types.js';

export class AttackDetectionAdapter extends AttackDetectionPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  async getStatus(userId: string): Promise<BruteForceStatus> {
    const response = await this.connection.admin('GET', `/attack-detection/brute-force/users/${segment(userId)}`);
    return response.data as BruteForceStatus;
  }

  async clear(userId: string): Promise<void> {
    await this.connection.admin('DELETE', `/attack-detection/brute-force/users/${segment(userId)}`);
  }

  async clearAll(): Promise<void> {
    await this.connection.admin('DELETE', '/attack-detection/brute-force/users');
  }
}
