import type { MockStore } from '../../mocks/mock-store.js';
import { grantsScope, subjectOf } from '../../mocks/stores/authz-evaluate.js';
import { isPermission } from '../../mocks/stores/authz-state.js';
import type { MockResourceServer } from '../../mocks/stores/authz-state.js';
import { AuthorizationPort } from './authorization.port.js';
import type {
  AuthzEvaluationRequest,
  AuthzEvaluationResponse,
  AuthzEvaluationResult,
  AuthzSettings,
} from './authorization.types.js';

export class AuthorizationMock extends AuthorizationPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async getSettings(clientUuid: string): Promise<AuthzSettings> {
    const server = this.server(clientUuid);
    return structuredClone({
      ...server.settings,
      resources: [...server.resources.values()],
      policies: [...server.policies.values()],
      scopes: [...server.scopes.values()],
    });
  }

  async updateSettings(clientUuid: string, settings: AuthzSettings): Promise<void> {
    const server = this.server(clientUuid);
    server.settings = { ...server.settings, ...structuredClone(settings) };
  }

  async importConfig(clientUuid: string, settings: AuthzSettings): Promise<void> {
    const server = this.server(clientUuid);
    const { resources = [], scopes = [], policies = [], ...rest } = structuredClone(settings);
    server.settings = { ...server.settings, ...rest };
    for (const scope of scopes) server.scopes.set(scope.id ?? scope.name ?? '', scope);
    for (const resource of resources) server.resources.set(resource._id ?? resource.name ?? '', resource);
    for (const policy of policies) server.policies.set(policy.id ?? policy.name ?? '', policy);
  }

  async evaluatePolicies(clientUuid: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse> {
    return this.evaluate(clientUuid, request);
  }

  async evaluatePermissions(clientUuid: string, request: AuthzEvaluationRequest): Promise<AuthzEvaluationResponse> {
    return this.evaluate(clientUuid, request);
  }

  private evaluate(clientUuid: string, request: AuthzEvaluationRequest): AuthzEvaluationResponse {
    const server = this.server(clientUuid);
    const subject = subjectOf(this.store, request.userId, clientUuid, request.roleIds);
    const wanted = request.resources?.map((resource) => resource.name);
    const results: AuthzEvaluationResult[] = [...server.resources.values()]
      .filter((resource) => wanted === undefined || wanted.includes(resource.name))
      .map((resource) => {
        const scopes = resource.scopes ?? [];
        const allowedScopes = scopes.filter((scope) => grantsScope(server, resource, scope.id, subject));
        const permitted = scopes.length === 0 ? grantsScope(server, resource, undefined, subject) : allowedScopes.length > 0;
        return {
          resource: structuredClone(resource),
          scopes: structuredClone(scopes),
          status: permitted ? 'PERMIT' : 'DENY',
          allowedScopes: structuredClone(allowedScopes),
          deniedScopes: structuredClone(scopes.filter((scope) => !allowedScopes.includes(scope))),
          policies: this.policyResults(server, resource._id ?? '', permitted),
        };
      });
    return {
      results,
      entitlements: request.entitlements ?? false,
      status: results.some((result) => result.status === 'PERMIT') ? 'PERMIT' : 'DENY',
    };
  }

  private policyResults(server: MockResourceServer, resourceId: string, permitted: boolean) {
    return [...server.policies.values()]
      .filter((policy) => isPermission(policy) && (policy.resources ?? []).includes(resourceId))
      .map((policy) => ({ policy: structuredClone(policy), status: permitted ? 'PERMIT' : 'DENY' }));
  }

  private server(clientUuid: string): MockResourceServer {
    this.store.requireClient(clientUuid);
    return this.store.authz.of(clientUuid);
  }
}
