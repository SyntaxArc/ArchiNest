import type { MockStore } from '../../mocks/mock-store.js';
import type { MockOrganization } from '../../mocks/stores/organization-state.js';

function claimFor({ representation }: MockOrganization): Record<string, unknown> {
  const domain = representation.domains?.[0]?.name;
  return {
    ...representation.attributes,
    id: representation.id,
    ...(domain === undefined ? {} : { domain }),
  };
}

export function organizationClaim(store: MockStore, userId: string, scope: unknown): Record<string, unknown> {
  const scopes = typeof scope === 'string' ? scope.split(' ') : [];
  const memberships = [...store.organization.organizations.values()].filter((entry) => entry.members.has(userId));
  const aliasOf = (entry: MockOrganization): string => String(entry.representation.alias ?? entry.representation.name);
  const asked = scopes.includes('organization:*')
    ? memberships
    : memberships.filter((entry) => scopes.includes(`organization:${aliasOf(entry)}`));
  const selected = asked.length === 0 && scopes.includes('organization') && memberships.length === 1 ? memberships : asked;
  if (selected.length === 0) return {};
  return { organization: Object.fromEntries(selected.map((entry) => [aliasOf(entry), claimFor(entry)])) };
}
