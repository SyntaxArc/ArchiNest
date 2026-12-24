import { readFileSync } from 'node:fs';
import { createServer as createProxy } from 'node:http';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

  it('tunnels through HTTPS_PROXY and takes the CA from REQUESTS_CA_BUNDLE', async () => {
    const tunnels: string[] = [];
    const proxy = createProxy();
    proxy.on('connect', (request, client, head) => {
      tunnels.push(request.url ?? '');
      const upstream = connect((server.address() as AddressInfo).port, 'localhost', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.write(head);
        upstream.pipe(client).pipe(upstream);
      });
      client.on('error', () => upstream.destroy());
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    for (const name of ['https_proxy', 'no_proxy', 'NO_PROXY']) vi.stubEnv(name, '');
    vi.stubEnv('HTTPS_PROXY', `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
    vi.stubEnv('REQUESTS_CA_BUNDLE', file('ca.crt'));
    try {
      (await createVaultClient(config())).close();
      expect(tunnels).toEqual([`localhost:${(server.address() as AddressInfo).port}`]);
    } finally {
      vi.unstubAllEnvs();
      proxy.closeAllConnections();
      proxy.close();
    }
  });
});
