import type { ClientCertificate } from '../../resources/client-certificates/client-certificates.types.js';
import type { ClientInitialAccess } from '../../resources/client-initial-access/client-initial-access.types.js';

export class ClientState {
  readonly rotatedSecrets = new Map<string, string>();
  readonly nodes = new Map<string, Set<string>>();

  readonly certificates = new Map<string, ClientCertificate>();
  readonly initialAccess = new Map<string, ClientInitialAccess>();

  clear(): void {
    this.certificates.clear();
    this.initialAccess.clear();
    this.rotatedSecrets.clear();
    this.nodes.clear();
  }
}
