import { randomUUID } from 'node:crypto';
import { KeycloakResourceExistsError, KeycloakResourceNotFoundError, UserAlreadyExistsError } from '@archinest/core';
import { matches, page } from '../../mocks/mock-store.js';
import type { MockStore } from '../../mocks/mock-store.js';
import { UsersPort } from './users.port.js';
import type { KeycloakSession } from '../sessions/sessions.types.js';
import type {
  CreateUserInput,
  FederatedIdentity,
  ImpersonationResult,
  KeycloakCredential,
  KeycloakUser,
  UpdateUserInput,
  UserConsent,
  UserGroupQuery,
  UserProfileConfig,
  UserSearchQuery,
} from './users.types.js';

export class UsersMock extends UsersPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async create(input: CreateUserInput): Promise<string> {
    const { users, groups } = this.store;
    if ([...users.values()].some((user) => user.representation.username === input.username.toLowerCase())) {
      throw new UserAlreadyExistsError({ username: input.username });
    }
    if (input.email !== undefined && [...users.values()].some((user) => user.representation.email === input.email)) {
      throw new UserAlreadyExistsError({ email: input.email });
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
    this.store.realmState.recordAdminEvent('CREATE', 'USER', `users/${id}`);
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

  async countGroups(userId: string, query?: UserGroupQuery): Promise<number> {
    const names = [...this.store.requireUser(userId).groups].map((id) => this.store.requireGroup(id).name);
    return names.filter((name) => matches(name, query?.search, false)).length;
  }

  async moveCredentialToFirst(userId: string, credentialId: string): Promise<void> {
    await this.requireCredential(userId, credentialId);
  }

  async moveCredentialAfter(userId: string, credentialId: string, previousCredentialId: string): Promise<void> {
    await this.requireCredential(userId, credentialId);
    await this.requireCredential(userId, previousCredentialId);
  }

  async disableCredentialTypes(userId: string, _credentialTypes: string[]): Promise<void> {
    this.store.requireUser(userId);
  }

  async listConfiguredCredentialTypes(userId: string): Promise<string[]> {
    this.store.requireUser(userId);
    return [];
  }

  async listConsents(userId: string): Promise<UserConsent[]> {
    this.store.requireUser(userId);
    return [];
  }

  async revokeConsent(userId: string, clientId: string): Promise<void> {
    this.store.requireUser(userId);
    throw new KeycloakResourceNotFoundError({ clientId });
  }

  async listFederatedIdentities(userId: string): Promise<FederatedIdentity[]> {
    this.store.requireUser(userId);
    return [...this.store.userState.identitiesOf(userId).values()].map((identity) => ({ ...identity }));
  }

  async addFederatedIdentity(userId: string, provider: string, identity: FederatedIdentity): Promise<void> {
    this.store.requireUser(userId);
    const identities = this.store.userState.identitiesOf(userId);
    if (identities.has(provider)) throw new KeycloakResourceExistsError({ provider });
    identities.set(provider, { ...identity, identityProvider: provider });
  }

  async removeFederatedIdentity(userId: string, provider: string): Promise<void> {
    this.store.requireUser(userId);
    if (!this.store.userState.identitiesOf(userId).delete(provider)) throw new KeycloakResourceNotFoundError({ provider });
  }

  async listOfflineSessions(userId: string, clientUuid: string): Promise<KeycloakSession[]> {
    this.store.requireUser(userId);
    this.store.requireClient(clientUuid);
    return [];
  }

  async getUnmanagedAttributes(userId: string): Promise<Record<string, string[]>> {
    const managed = new Set(this.store.userState.profile.attributes.map((attribute) => attribute.name));
    const attributes = this.store.requireUser(userId).representation.attributes ?? {};
    return Object.fromEntries(Object.entries(attributes).filter(([name]) => !managed.has(name)));
  }

  async impersonate(userId: string): Promise<ImpersonationResult> {
    this.store.requireUser(userId);
    return { sameRealm: true, redirect: `${this.store.issuer}/account` };
  }

  async getProfileConfig(): Promise<UserProfileConfig> {
    return structuredClone(this.store.userState.profile);
  }

  async updateProfileConfig(config: UserProfileConfig): Promise<UserProfileConfig> {
    this.store.userState.profile = structuredClone(config);
    return structuredClone(config);
  }

  async getProfileMetadata(): Promise<Record<string, unknown>> {
    return { attributes: structuredClone(this.store.userState.profile.attributes) };
  }

  private async requireCredential(userId: string, credentialId: string): Promise<void> {
    const credentials = await this.listCredentials(userId);
    if (!credentials.some((credential) => credential.id === credentialId)) {
      throw new KeycloakResourceNotFoundError({ credentialId });
    }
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
