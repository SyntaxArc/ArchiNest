import type { ClientCertificate, KeyStoreConfig } from './client-certificates.types.js';

export abstract class ClientCertificatesPort {
  abstract get(clientUuid: string, attribute: string): Promise<ClientCertificate>;
  abstract generate(clientUuid: string, attribute: string): Promise<ClientCertificate>;
  abstract download(clientUuid: string, attribute: string, config: KeyStoreConfig): Promise<Buffer>;
  abstract generateAndDownload(clientUuid: string, attribute: string, config: KeyStoreConfig): Promise<Buffer>;
}
