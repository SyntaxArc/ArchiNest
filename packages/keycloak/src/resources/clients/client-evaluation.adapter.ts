import { adminGet, adminList } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { asRecord, segment } from '../../internal/payload.js';
import type { KeycloakRole } from '../roles/roles.types.js';
import { ClientEvaluationPort } from './client-evaluation.port.js';
import type { ClientEvaluationQuery, ProtocolMapperEvaluation } from './clients.types.js';

export class ClientEvaluationAdapter extends ClientEvaluationPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  generateAccessToken(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return this.example(id, 'generate-example-access-token', query);
  }

  generateIdToken(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return this.example(id, 'generate-example-id-token', query);
  }

  generateUserinfo(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return this.example(id, 'generate-example-userinfo', query);
  }

  generateSamlResponse(id: string, query?: ClientEvaluationQuery): Promise<unknown> {
    return adminGet(this.connection, `${this.at(id)}/generate-example-saml-response`, query);
  }

  listProtocolMappers(id: string, query?: ClientEvaluationQuery): Promise<ProtocolMapperEvaluation[]> {
    return adminList(this.connection, `${this.at(id)}/protocol-mappers`, query);
  }

  listGrantedScopeRoles(id: string, containerId: string, query?: ClientEvaluationQuery): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${this.at(id)}/scope-mappings/${segment(containerId)}/granted`, query);
  }

  listNotGrantedScopeRoles(id: string, containerId: string, query?: ClientEvaluationQuery): Promise<KeycloakRole[]> {
    return adminList(this.connection, `${this.at(id)}/scope-mappings/${segment(containerId)}/not-granted`, query);
  }

  getInstallationProvider(id: string, providerId: string): Promise<unknown> {
    return adminGet(this.connection, `/clients/${segment(id)}/installation/providers/${segment(providerId)}`);
  }

  private async example(id: string, operation: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>> {
    return asRecord(await adminGet(this.connection, `${this.at(id)}/${operation}`, query));
  }

  private at(id: string): string {
    return `/clients/${segment(id)}/evaluate-scopes`;
  }
}
