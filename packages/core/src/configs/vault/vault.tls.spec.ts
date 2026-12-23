import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateRedisCertificates } from '../../../../../test-support/certificates.js';
import type { CertificateAuthority } from '../../../../../test-support/certificates.js';
import { ConfigurationError } from '../../models/errors/system.errors.js';
import { VaultAuthMethod, VaultConfigSection } from '../sections/vault.section.js';
import { createVaultClient } from './vault.client.js';

describe('Vault TLS', () => {
  let authority: CertificateAuthority;
  let server: Server;
  let logins: string[] = [];

  const file = (name: string): string => join(authority.directory, name);

  function config(): VaultConfigSection {
    const section = new VaultConfigSection();
    section.ADDR = `https://localhost:${(server.address() as AddressInfo).port}`;
    section.TOKEN = 'token';
    section.HTTP.RETRIES_MAX_ATTEMPTS = 0;
    return section;
  }

  beforeAll(async () => {
    authority = generateRedisCertificates();
    server = createServer(
      {
        key: readFileSync(file('server.key')),
        cert: readFileSync(file('server.crt')),
        ca: readFileSync(file('ca.crt')),
        requestCert: true,
        rejectUnauthorized: false,
      },
      (request, response) => {
        const peer = (request.socket as TLSSocket).getPeerCertificate();
        if (request.url?.endsWith('login') === true) logins.push(`${request.url} ${String(peer.subject?.CN ?? 'anonymous')}`);
        response.end(JSON.stringify({ auth: { client_token: 'issued' }, data: {} }));
      },
    );
    await new Promise<void>((resolve) => server.listen(0, resolve));
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    authority.remove();
  });

  it('refuses an unknown certificate unless a CA is given or verification is off', async () => {
    await expect(createVaultClient(config())).rejects.toThrow(ConfigurationError);

    const trusted = config();
    trusted.TLS.CA_CERT_PATH = file('ca.crt');
    (await createVaultClient(trusted)).close();

    const unverified = config();
    unverified.TLS.VERIFY_SSL = false;
    (await createVaultClient(unverified)).close();
  });

  it('presents the client certificate for cert auth', async () => {
    logins = [];
    const section = config();
    section.AUTH_METHOD = VaultAuthMethod.Cert;
    Object.assign(section.TLS, { CA_CERT_PATH: file('ca.crt'), CLIENT_CERT_PATH: file('client.crt'), CLIENT_KEY_PATH: file('client.key') });
    (await createVaultClient(section)).close();

    expect(logins).toEqual(['/v1/auth/cert/login archinest-client']);
  });
});
