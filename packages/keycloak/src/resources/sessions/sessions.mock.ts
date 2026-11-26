import { KeycloakResourceNotFoundError } from '@archinest/core';
import { page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import { SessionsPort } from './sessions.port.js';
import type { KeycloakSession } from './sessions.types.js';

export class SessionsMock extends SessionsPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async listForUser(userId: string): Promise<KeycloakSession[]> {
    this.store.requireUser(userId);
    return [...this.store.sessions.values()]
      .filter((session) => session.userId === userId)
      .map((session) => this.store.toSession(session));
  }

  async logoutUser(userId: string): Promise<void> {
    this.store.requireUser(userId);
    this.store.endSessionsOf(userId);
  }

  async delete(sessionId: string): Promise<void> {
    if (!this.store.sessions.has(sessionId)) throw new KeycloakResourceNotFoundError({ sessionId });
    this.store.endSession(sessionId);
  }

  async listForClient(clientId: string, first?: number, max?: number): Promise<KeycloakSession[]> {
    this.store.clientByClientId(clientId);
    return page(
      [...this.store.sessions.values()]
        .filter((session) => session.clientId === clientId)
        .map((session) => this.store.toSession(session)),
      first,
      max,
    );
  }
}
