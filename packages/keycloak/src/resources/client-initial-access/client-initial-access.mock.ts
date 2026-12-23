import { randomBytes, randomUUID } from 'node:crypto';
import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { ClientInitialAccessPort } from './client-initial-access.port.js';
import type { ClientInitialAccess, ClientInitialAccessInput } from './client-initial-access.types.js';

export class ClientInitialAccessMock extends ClientInitialAccessPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async list(): Promise<ClientInitialAccess[]> {
    return structuredClone([...this.store.client.initialAccess.values()]);
  }

  async create(input: ClientInitialAccessInput): Promise<ClientInitialAccess> {
    const id: string = randomUUID();
    const count = input.count ?? 1;
    const stored = { id, count, remainingCount: count, expiration: input.expiration ?? 0, timestamp: Math.floor(Date.now() / 1000) };
    this.store.client.initialAccess.set(id, stored);
    return { ...stored, token: randomBytes(32).toString('base64url') };
  }

  async delete(accessId: string): Promise<void> {
    if (!this.store.client.initialAccess.delete(accessId)) throw new KeycloakResourceNotFoundError({ accessId });
  }
}
