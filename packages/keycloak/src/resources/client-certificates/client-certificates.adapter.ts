import { adminGet } from '../../internal/admin-requests.js';
import type { KeycloakConnection } from '../../internal/keycloak.connection.js';
import { segment } from '../../internal/payload.js';
import { ClientCertificatesPort } from './client-certificates.port.js';
import type { ClientCertificate, KeyStoreConfig } from './client-certificates.types.js';

function at(clientUuid: string, attribute: string): string {
  return `/clients/${segment(clientUuid)}/certificates/${segment(attribute)}`;
}

export class ClientCertificatesAdapter extends ClientCertificatesPort {
  constructor(private readonly connection: KeycloakConnection) {
    super();
  }

  get(clientUuid: string, attribute: string): Promise<ClientCertificate> {
    return adminGet(this.connection, at(clientUuid, attribute));
  }

  async generate(clientUuid: string, attribute: string): Promise<ClientCertificate> {
    const response = await this.connection.admin('POST', `${at(clientUuid, attribute)}/generate`);
    return response.data as ClientCertificate;
  }

  download(clientUuid: string, attribute: string, config: KeyStoreConfig): Promise<Buffer> {
    return this.keystore(`${at(clientUuid, attribute)}/download`, config);
  }

  generateAndDownload(clientUuid: string, attribute: string, config: KeyStoreConfig): Promise<Buffer> {
    return this.keystore(`${at(clientUuid, attribute)}/generate-and-download`, config);
  }

  private async keystore(path: string, config: KeyStoreConfig): Promise<Buffer> {
    const response = await this.connection.admin('POST', path, { json: config, binary: true });
    return response.data as Buffer;
  }
}
