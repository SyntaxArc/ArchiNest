import type { KeycloakRole } from '../roles/roles.types.js';
import type { ClientEvaluationQuery, ProtocolMapperEvaluation } from './clients.types.js';

export abstract class ClientEvaluationPort {
  abstract generateAccessToken(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>>;
  abstract generateIdToken(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>>;
  abstract generateUserinfo(id: string, query?: ClientEvaluationQuery): Promise<Record<string, unknown>>;
  abstract generateSamlResponse(id: string, query?: ClientEvaluationQuery): Promise<unknown>;
  abstract listProtocolMappers(id: string, query?: ClientEvaluationQuery): Promise<ProtocolMapperEvaluation[]>;
  abstract listGrantedScopeRoles(id: string, containerId: string, query?: ClientEvaluationQuery): Promise<KeycloakRole[]>;
  abstract listNotGrantedScopeRoles(id: string, containerId: string, query?: ClientEvaluationQuery): Promise<KeycloakRole[]>;
  abstract getInstallationProvider(id: string, providerId: string): Promise<unknown>;
}
