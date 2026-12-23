import { randomBytes, randomUUID } from 'node:crypto';
import { KeycloakResourceNotFoundError } from '@archinest/core';
import type { MockStore } from '../../mocks/mock-store.js';
import { ClientCertificatesPort } from './client-certificates.port.js';
import type { ClientCertificate, KeyStoreConfig } from './client-certificates.types.js';

function material(): string {
  return randomBytes(32).toString('base64');
}

export class ClientCertificatesMock extends ClientCertificatesPort {
  constructor(private readonly store: MockStore) {
    super();
  }

  async get(clientUuid: string, attribute: string): Promise<ClientCertificate> {
    this.store.requireClient(clientUuid);
    return { ...this.store.client.certificates.get(`${clientUuid}:${attribute}`) };
  }

  async generate(clientUuid: string, attribute: string): Promise<ClientCertificate> {
    this.store.requireClient(clientUuid);
    const generated = { certificate: material(), kid: randomUUID() as string };
    this.store.client.certificates.set(`${clientUuid}:${attribute}`, generated);
    return { ...generated, privateKey: material() };
  }

  async download(clientUuid: string, attribute: string, _config: KeyStoreConfig): Promise<Buffer> {
    this.store.requireClient(clientUuid);
    if (!this.store.client.certificates.has(`${clientUuid}:${attribute}`)) {
      throw new KeycloakResourceNotFoundError({ attribute });
    }
    return randomBytes(64);
  }

  async generateAndDownload(clientUuid: string, attribute: string, config: KeyStoreConfig): Promise<Buffer> {
    await this.generate(clientUuid, attribute);
    return this.download(clientUuid, attribute, config);
  }
}
