import { randomUUID } from 'node:crypto';
import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { CreateClientInput, KeycloakClient } from '../resources/clients/clients.types.js';
import type { KeycloakGroup } from '../resources/groups/groups.types.js';
import type { RequiredActionConfig, RequiredActionProvider } from '../resources/required-actions/required-actions.types.js';
import type { KeycloakRole } from '../resources/roles/roles.types.js';
import type { KeycloakSession } from '../resources/sessions/sessions.types.js';
import type { KeycloakUser } from '../resources/users/users.types.js';
import { AuthzState } from './stores/authz-state.js';
import type { AuthzSubject } from './stores/authz-evaluate.js';
import { ClientState } from './stores/client-state.js';
import { ComponentState } from './stores/component-state.js';
import { IdentityState } from './stores/identity-state.js';
import { OrganizationState } from './stores/organization-state.js';
import { RealmState } from './stores/realm-state.js';
import { RoleState } from './stores/role-state.js';
import { ScopeState } from './stores/scope-state.js';
import { UserState } from './stores/user-state.js';

export interface KeycloakMockOptions {
  realm?: string;
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
  accessTokenLifespanSeconds?: number;
}

export interface SentEmail {
  userId: string;
  kind: 'execute-actions' | 'verify-email';
  actions: string[];
}

export interface MockUser {
  representation: KeycloakUser;
  password: string | undefined;
  temporaryPassword: boolean;
  realmRoles: Set<string>;
  clientRoles: Map<string, Set<string>>;
  groups: Set<string>;
  failures: number;
}

export interface MockGroup {
  id: string;
  name: string;
  path: string;
  parentId: string | undefined;
  attributes: Record<string, string[]>;
  realmRoles: Set<string>;
  clientRoles: Map<string, Set<string>>;
}

export interface MockClient {
  representation: KeycloakClient;
  secret: string;
  roles: Map<string, KeycloakRole>;
}

export interface MockSession {
  id: string;
  userId: string;
  username: string;
  clientId: string;
  start: number;
  lastAccess: number;
}

export function matches(value: string | undefined, needle: string | undefined, exact: boolean): boolean {
  if (needle === undefined) return true;
  if (value === undefined) return false;
  return exact ? value.toLowerCase() === needle.toLowerCase() : value.toLowerCase().includes(needle.toLowerCase());
}

export function page<T>(items: T[], first = 0, max = 100): T[] {
  return items.slice(first, first + max);
}

export class MockStore {
  readonly realm: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly lifespan: number;
  readonly sentEmails: SentEmail[] = [];
  readonly users = new Map<string, MockUser>();
  readonly realmRoles = new Map<string, KeycloakRole>();
  readonly clients = new Map<string, MockClient>();
  readonly groups = new Map<string, MockGroup>();
  readonly sessions = new Map<string, MockSession>();
  readonly refreshTokens = new Map<string, string>();
  readonly revokedTokens = new Set<string>();
  readonly endedSessions = new Set<string>();
  readonly requiredActionProviders = new Map<string, RequiredActionProvider>();
  readonly organization = new OrganizationState();
  readonly identity = new IdentityState();
  readonly userState = new UserState();
  readonly role = new RoleState();
  readonly scope = new ScopeState();
  readonly authz = new AuthzState();
  readonly client = new ClientState();
  readonly realmState: RealmState;
  readonly component: ComponentState;
  readonly requiredActionConfigs = new Map<string, RequiredActionConfig>();
  healthy = true;

  constructor(options: KeycloakMockOptions = {}) {
    this.realm = options.realm ?? 'test';
    this.issuer = options.issuer ?? `http://keycloak.mock/realms/${this.realm}`;
    this.clientId = options.clientId ?? 'test-client';
    this.clientSecret = options.clientSecret ?? 'test-secret';
    this.lifespan = options.accessTokenLifespanSeconds ?? 300;
    this.realmState = new RealmState(this.realm);
    this.component = new ComponentState(this.realm);
    this.registerClient({ clientId: this.clientId, enabled: true, serviceAccountsEnabled: true }, this.clientSecret);
    for (const alias of ['VERIFY_EMAIL', 'UPDATE_PASSWORD', 'UPDATE_PROFILE', 'CONFIGURE_TOTP']) {
      this.requiredActionProviders.set(alias, {
        alias,
        name: alias,
        providerId: alias,
        enabled: true,
        defaultAction: false,
        priority: 0,
      });
    }
  }

  reset(): void {
    this.users.clear();
    this.realmRoles.clear();
    this.groups.clear();
    this.sessions.clear();
    this.refreshTokens.clear();
    this.revokedTokens.clear();
    this.endedSessions.clear();
    this.sentEmails.length = 0;
    this.organization.clear();
    this.identity.clear();
    this.userState.clear();
    this.role.clear();
    this.scope.clear();
    this.authz.clear();
    this.component.clear();
    this.client.clear();
    this.realmState.clear();
    this.requiredActionConfigs.clear();
  }

  registerClient(input: CreateClientInput, secret: string = randomUUID()): string {
    const id: string = randomUUID();
    this.clients.set(id, { representation: { ...input, id }, secret, roles: new Map() });
    return id;
  }

  requireUser(userId: string): MockUser {
    const user = this.users.get(userId);
    if (user === undefined) throw new KeycloakResourceNotFoundError({ userId });
    return user;
  }

  requireGroup(groupId: string): MockGroup {
    const group = this.groups.get(groupId);
    if (group === undefined) throw new KeycloakResourceNotFoundError({ groupId });
    return group;
  }

  requireClient(id: string): MockClient {
    const client = this.clients.get(id);
    if (client === undefined) throw new KeycloakResourceNotFoundError({ id });
    return client;
  }

  clientByClientId(clientId: string): MockClient {
    const client = [...this.clients.values()].find((candidate) => candidate.representation.clientId === clientId);
    if (client === undefined) throw new KeycloakResourceNotFoundError({ clientId });
    return client;
  }

  findRole(idOrName: string): KeycloakRole | undefined {
    const all = [...this.realmRoles.values(), ...[...this.clients.values()].flatMap((client) => [...client.roles.values()])];
    return all.find((role) => role.id === idOrName) ?? this.realmRoles.get(idOrName);
  }

  requireRole(idOrName: string): KeycloakRole {
    const role = this.findRole(idOrName);
    if (role === undefined) throw new KeycloakResourceNotFoundError({ role: idOrName });
    return role;
  }

  authzSubject(userId: string | undefined, clientUuid: string, extraRoleIds: string[] = []): AuthzSubject {
    const user = userId === undefined ? undefined : this.users.get(userId);
    const names = user === undefined ? [] : this.effectiveRealmRoles(user);
    const roleIds = names.flatMap((name) => this.realmRoles.get(name)?.id ?? []);
    return { clientUuid, roleIds: new Set([...roleIds, ...extraRoleIds]), ...(userId === undefined ? {} : { userId }) };
  }

  compositeKey(role: KeycloakRole): string {
    if (role.clientRole !== true) return `realm:${role.name}`;
    const owner = [...this.clients.values()].find((client) => client.roles.get(role.name)?.id === role.id);
    return `client:${owner?.representation.clientId ?? ''}:${role.name}`;
  }

  removeRole(role: KeycloakRole): void {
    this.role.composites.delete(this.compositeKey(role));
    for (const members of this.role.composites.values()) members.delete(role.id ?? role.name);
    if (role.clientRole !== true) this.realmRoles.delete(role.name);
    for (const client of this.clients.values()) {
      if (client.roles.get(role.name)?.id === role.id) client.roles.delete(role.name);
    }
    if (role.clientRole !== true) {
      for (const holder of [...this.users.values(), ...this.groups.values()]) holder.realmRoles.delete(role.name);
    }
  }

  requireRealmRole(name: string): KeycloakRole {
    const role = this.realmRoles.get(name);
    if (role === undefined) throw new KeycloakResourceNotFoundError({ role: name });
    return role;
  }

  effectiveRealmRoles(user: MockUser): string[] {
    const roles = new Set(user.realmRoles);
    for (const groupId of user.groups) {
      for (const role of this.groups.get(groupId)?.realmRoles ?? []) roles.add(role);
    }
    return [...roles];
  }

  endSession(sessionId: string): void {
    this.endedSessions.add(sessionId);
    this.sessions.delete(sessionId);
  }

  endSessionsOf(userId: string): void {
    for (const session of [...this.sessions.values()]) {
      if (session.userId === userId) this.endSession(session.id);
    }
  }

  toSession(session: MockSession): KeycloakSession {
    return {
      id: session.id,
      userId: session.userId,
      username: session.username,
      start: session.start,
      lastAccess: session.lastAccess,
      clients: { [session.clientId]: session.clientId },
    };
  }

  toGroup(group: MockGroup): KeycloakGroup {
    return {
      id: group.id,
      name: group.name,
      path: group.path,
      attributes: { ...group.attributes },
      subGroups: [...this.groups.values()].filter((child) => child.parentId === group.id).map((child) => this.toGroup(child)),
    };
  }
}
