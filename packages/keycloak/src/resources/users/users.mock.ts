import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import { UsersPort } from './users.port.js';
import type { CreateUserInput, KeycloakCredential, KeycloakUser, UpdateUserInput, UserSearchQuery } from './users.types.js';

export class UsersMock extends UsersPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(input: CreateUserInput): Promise<string> {
    const { users, groups } = this.store;
    if ([...users.values()].some((user) => user.representation.username === input.username.toLowerCase())) {
      throw new KeycloakResourceExistsError({ username: input.username });
    }
    if (input.email !== undefined && [...users.values()].some((user) => user.representation.email === input.email)) {
      throw new KeycloakResourceExistsError({ email: input.email });
    }
    const { password, temporaryPassword, groups: groupPaths, ...rest } = input;
    const id = randomUUID();
    users.set(id, {
      representation: {
        enabled: true,
        emailVerified: false,
        requiredActions: [],
        ...rest,
        username: input.username.toLowerCase(),
        id,
        createdTimestamp: Date.now(),
      },
      password,
      temporaryPassword: temporaryPassword ?? false,
      realmRoles: new Set(),
      clientRoles: new Map(),
      groups: new Set(),
      failures: 0,
    });
    for (const path of groupPaths ?? []) {
      const group = [...groups.values()].find((candidate) => candidate.path === path);
      if (group === undefined) throw new KeycloakResourceNotFoundError({ group: path });
      this.store.requireUser(id).groups.add(group.id);
    }
    return id;
  }

  async get(userId: string): Promise<KeycloakUser> {
    return { ...this.store.requireUser(userId).representation };
  }

  async getByUsername(username: string): Promise<KeycloakUser> {
    const user = [...this.store.users.values()].find(
      (candidate) => candidate.representation.username === username.toLowerCase(),
    );
    if (user === undefined) throw new KeycloakResourceNotFoundError({ username });
    return { ...user.representation };
  }

  async getByEmail(email: string): Promise<KeycloakUser> {
    const user = [...this.store.users.values()].find(
      (candidate) => candidate.representation.email?.toLowerCase() === email.toLowerCase(),
    );
    if (user === undefined) throw new KeycloakResourceNotFoundError({ email });
    return { ...user.representation };
  }

  async search(query?: UserSearchQuery): Promise<KeycloakUser[]> {
    return page(this.filter(query), query?.first, query?.max);
  }

  async count(query?: UserSearchQuery): Promise<number> {
    return this.filter(query).length;
  }

  async update(userId: string, input: UpdateUserInput): Promise<void> {
    const user = this.store.requireUser(userId);
    user.representation = { ...user.representation, ...input };
  }

  async delete(userId: string): Promise<void> {
    this.store.requireUser(userId);
    this.store.users.delete(userId);
    this.store.endSessionsOf(userId);
  }

  async setEnabled(userId: string, enabled: boolean): Promise<void> {
    this.store.requireUser(userId).representation.enabled = enabled;
  }

  async setPassword(userId: string, password: string, temporary = false): Promise<void> {
    const user = this.store.requireUser(userId);
    user.password = password;
    user.temporaryPassword = temporary;
  }

  async listCredentials(userId: string): Promise<KeycloakCredential[]> {
    return this.store.requireUser(userId).password === undefined ? [] : [{ id: `${userId}-password`, type: 'password' }];
  }

  async deleteCredential(userId: string, credentialId: string): Promise<void> {
    const user = this.store.requireUser(userId);
    if (credentialId !== `${userId}-password` || user.password === undefined) {
      throw new KeycloakResourceNotFoundError({ credentialId });
    }
    user.password = undefined;
  }

  private filter(query: UserSearchQuery | undefined): KeycloakUser[] {
    const exact = query?.exact ?? false;
    return [...this.store.users.values()]
      .map((user) => user.representation)
      .filter((user) => {
        const searched =
          query?.search === undefined ||
          [user.username, user.email, user.firstName, user.lastName].some((value) => matches(value, query.search, false));
        return (
          searched &&
          matches(user.username, query?.username, exact) &&
          matches(user.email, query?.email, exact) &&
          matches(user.firstName, query?.firstName, exact) &&
          matches(user.lastName, query?.lastName, exact) &&
          (query?.enabled === undefined || user.enabled === query.enabled)
        );
      })
      .map((user) => ({ ...user }));
  }
}
