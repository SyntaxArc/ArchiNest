import type { ClientInitialAccess, ClientInitialAccessInput } from './client-initial-access.types.js';

export abstract class ClientInitialAccessPort {
  abstract list(): Promise<ClientInitialAccess[]>;
  abstract create(input: ClientInitialAccessInput): Promise<ClientInitialAccess>;
  abstract delete(accessId: string): Promise<void>;
}
