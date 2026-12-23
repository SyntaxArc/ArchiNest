import { describe, expect, it } from 'vitest';
import { MAX_ACTOR_DEPTH, parseActorChain, parseOrganizations, resolveOwner, selectOrganization } from './ownership.js';

const SUB = '11111111-1111-4111-8111-111111111111';
const ORGANIZATION = '22222222-2222-4222-8222-222222222222';
const context = { sub: SUB, scopes: ['openid'], organizations: {} };

describe('parseActorChain', () => {
  it('reads users and clients outermost first and skips anonymous entries', () => {
    const act = { sub: 'admin', act: { act: { azp: 'agent' } } };
    expect(parseActorChain(act)).toEqual([
      { id: 'admin', type: 'USER' },
      { id: 'agent', type: 'CLIENT' },
    ]);
  });

  it('truncates a chain that is too deep', () => {
    let act: Record<string, unknown> = { sub: 'last' };
    for (let index = 0; index < MAX_ACTOR_DEPTH + 3; index += 1) act = { sub: `actor-${index}`, act };
    expect(parseActorChain(act)).toHaveLength(MAX_ACTOR_DEPTH);
  });
});

describe('organizations', () => {
  it('reads aliases from a string or a list', () => {
    expect(parseOrganizations('acme')).toEqual({ acme: {} });
    expect(parseOrganizations(['acme', 'other'])).toEqual({ acme: {}, other: {} });
    expect(parseOrganizations(undefined)).toEqual({});
  });

  it('selects nothing when every organization is asked for', () => {
    const organizations = { acme: { id: ORGANIZATION } };
    expect(selectOrganization(organizations, ['organization:*'], false)).toBeUndefined();
    expect(() => selectOrganization(organizations, ['organization:*'], true)).toThrow('Insufficient permissions');
  });

  it('refuses a required organization claim without identifiers', () => {
    expect(() => selectOrganization({ acme: {} }, [], true)).toThrow('Insufficient permissions');
  });
});

describe('resolveOwner', () => {
  it('returns a frozen personal owner', () => {
    const owner = resolveOwner(context);
    expect(owner).toEqual({ ownerId: SUB, type: 'USER' });
    expect(Object.isFrozen(owner)).toBe(true);
  });

  it('never falls back to personal ownership under an organization scope', () => {
    expect(() => resolveOwner({ ...context, scopes: ['organization:acme'] })).toThrow('Insufficient permissions');
  });
});
