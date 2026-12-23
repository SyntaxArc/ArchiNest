import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import { ClientEvaluationPort } from './client-evaluation.port.js';
import type { ClientEvaluationQuery, ProtocolMapperEvaluation } from './clients.types.js';

const INSTALLATION_PROVIDERS = ['keycloak-oidc-keycloak-json', 'keycloak-oidc-jboss-subsystem'];

export class ClientEvaluationMock extends ClientEvaluationPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async generateAccessToken(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return { ...this.example(id, query), ...this.mapped(id, 'access.token.claim'), typ: 'Bearer' };
  }

  async generateIdToken(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return { ...this.example(id, query), ...this.mapped(id, 'id.token.claim'), typ: 'ID' };
  }

  async generateUserinfo(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return this.example(id, query);
  }

  async generateSamlResponse(id: string): Promise<unknown> {
    this.store.requireClient(id);
    return '';
  }

  async listProtocolMappers(id: string): Promise<ProtocolMapperEvaluation[]> {
    this.store.requireClient(id);
    return [];
  }

  async listGrantedScopeRoles(id: string, containerId: string): Promise<KeycloakRole[]> {
    this.store.requireClient(id);
    return this.rolesOf(containerId);
  }

  async listNotGrantedScopeRoles(id: string, containerId: string): Promise<KeycloakRole[]> {
    this.store.requireClient(id);
    this.rolesOf(containerId);
    return [];
  }

  async getInstallationProvider(id: string, providerId: string): Promise<unknown> {
    const client = this.store.requireClient(id);
    if (!INSTALLATION_PROVIDERS.includes(providerId)) throw new KeycloakResourceNotFoundError({ providerId });
    return { realm: this.store.realm, resource: client.representation.clientId };
  }

  private example(id: string, query: ClientEvaluationQuery | undefined): Record<string, unknown> {
    const { clientId } = this.store.requireClient(id).representation;
    return {
      iss: this.store.issuer,
      azp: clientId,
      ...(query?.userId === undefined ? {} : { sub: this.store.requireUser(query.userId).representation.id }),
      ...(query?.scope === undefined ? {} : { scope: query.scope }),
    };
  }

  private mapped(id: string, switchedBy: string): Record<string, unknown> {
    const scopes = [...this.store.scope.assigned(`default:${id}`)].map((scopeId) => `scope:${scopeId}`);
    const mappers = [`client:${id}`, ...scopes].flatMap((key) => [...this.store.scope.mappersOf(key).values()]);
    const claims: Record<string, unknown> = {};
    const audiences: string[] = [];
    for (const { protocolMapper, config } of mappers) {
      if (config[switchedBy] !== 'true') continue;
      const claim = config['claim.name'];
      if (protocolMapper === 'oidc-hardcoded-claim-mapper' && claim !== undefined) claims[claim] = config['claim.value'];
      const audience = config['included.client.audience'] ?? config['included.custom.audience'];
      if (protocolMapper === 'oidc-audience-mapper' && audience !== undefined) audiences.push(audience);
    }
    return audiences.length === 0 ? claims : { ...claims, aud: audiences };
  }

  private rolesOf(containerId: string): KeycloakRole[] {
    if (containerId === this.store.realm) return [...this.store.realmRoles.values()];
    return [...this.store.requireClient(containerId).roles.values()];
  }
}
