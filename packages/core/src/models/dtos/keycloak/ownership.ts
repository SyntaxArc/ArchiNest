import { KeycloakInsufficientPermissionsError, KeycloakInvalidTokenError } from '../../errors/keycloak.errors.js';
import { ActorType } from '../../types/actor.type.js';
import { OwnerType } from '../../types/owner.type.js';

export interface Actor {
  readonly id: string;
  readonly type: ActorType;
}

export interface OrganizationClaim {
  readonly id?: string;
  readonly domain?: string;
  readonly [attribute: string]: unknown;
}

export type Organizations = Readonly<Record<string, OrganizationClaim>>;

export interface Owner {
  readonly ownerId: string;
  readonly type: OwnerType;
  readonly user?: Readonly<Record<string, unknown>>;
  readonly organization?: OrganizationClaim;
}

export interface OwnershipContext {
  readonly sub: string;
  readonly scopes: readonly string[];
  readonly organizations: Organizations;
  readonly selectedOrganization?: OrganizationClaim | undefined;
  readonly rawOrganizationClaim?: unknown;
  readonly userInfo?: Readonly<Record<string, unknown>> | undefined;
}

export const MAX_ACTOR_DEPTH = 8;

const ALL_ORGANIZATIONS = 'organization:*';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function parseActorChain(act: unknown): Actor[] {
  const chain: Actor[] = [];
  let current = act;
  while (isRecord(current) && chain.length < MAX_ACTOR_DEPTH) {
    const sub = text(current['sub']);
    const clientId = text(current['client_id']) ?? text(current['azp']);
    if (sub !== undefined) chain.push({ id: sub, type: ActorType.User });
    else if (clientId !== undefined) chain.push({ id: clientId, type: ActorType.Client });
    current = current['act'];
  }
  return chain;
}

export function parseOrganizations(claim: unknown): Organizations {
  if (typeof claim === 'string') return claim === '' ? {} : { [claim]: {} };
  if (Array.isArray(claim)) {
    return Object.fromEntries(claim.filter((alias) => typeof alias === 'string').map((alias) => [alias, {}]));
  }
  if (!isRecord(claim)) return {};
  return Object.fromEntries(
    Object.entries(claim).map(([alias, details]) => [alias, isRecord(details) ? details : {}]),
  );
}

export function isOrganizationScope(scope: string): boolean {
  return scope === 'organization' || scope.startsWith('organization:');
}

function denied(reason: string, details: Record<string, unknown> = {}): KeycloakInsufficientPermissionsError {
  return new KeycloakInsufficientPermissionsError({ reason, ...details });
}

export function selectOrganization(
  organizations: Organizations,
  scopes: readonly string[],
  required: boolean,
): OrganizationClaim | undefined {
  const byId = new Map<string, OrganizationClaim>();
  for (const organization of Object.values(organizations)) {
    if (text(organization.id) !== undefined) byId.set(String(organization.id), organization);
  }
  if (required && Object.keys(organizations).length > 0 && byId.size === 0) {
    throw denied('invalid organization claim');
  }
  let selected: OrganizationClaim | undefined;
  if (!scopes.includes(ALL_ORGANIZATIONS)) {
    if (byId.size > 1) throw denied('multiple organizations selected', { organizationCount: byId.size });
    [selected] = byId.values();
  }
  if (required && selected === undefined) throw denied('organization not selected');
  return selected;
}

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new KeycloakInvalidTokenError({ reason: `invalid ${field} UUID` });
  }
  return value;
}

export function resolveOwner(context: OwnershipContext): Owner {
  const sub = uuid(context.sub, 'user');
  if (context.scopes.includes(ALL_ORGANIZATIONS)) throw denied('wildcard organization ownership');
  const organizations = Object.values(context.organizations);
  const selected = context.selectedOrganization;
  if (selected !== undefined) {
    if (
      selected.id === undefined ||
      organizations.length === 0 ||
      organizations.some((organization) => organization.id !== selected.id)
    ) {
      throw denied('inconsistent organization selection');
    }
    const ownerId = uuid(selected.id, 'organization');
    return Object.freeze({ ownerId, type: OwnerType.Organization, organization: selected });
  }
  if (
    organizations.length > 0 ||
    context.rawOrganizationClaim !== undefined ||
    context.scopes.some(isOrganizationScope)
  ) {
    throw denied('organization not selected');
  }
  return Object.freeze({
    ownerId: sub,
    type: OwnerType.User,
    ...(context.userInfo === undefined ? {} : { user: context.userInfo }),
  });
}
