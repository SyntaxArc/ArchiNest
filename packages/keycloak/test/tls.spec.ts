import 'reflect-metadata';
import {
  KeycloakConfigSection,
  KeycloakUnavailableError,
} from '@archinest/core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  KeycloakAdapter,
} from '../src/index.js';

function opensslAvailable(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!opensslAvailable())('TLS options', () => {
  let directory = '';
  let server: Server;
  let url = '';
  const seenClientCerts: boolean[] = [];

  function generate(name: string): { cert: string; key: string } {
    const cert = join(directory, `${name}.pem`);
    const key = join(directory, `${name}.key`);
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', `/CN=${name}`, '-addext', 'subjectAltName=IP:127.0.0.1'],
      { stdio: 'ignore' },
    );
    return { cert, key };
  }

  function config(overrides: Partial<KeycloakConfigSection['TLS']>): KeycloakConfigSection {
    const section = Object.assign(new KeycloakConfigSection(), { SERVER_URL: url, REALM_NAME: 'r', MAX_RETRIES: 0, TIMEOUT: 3 });
    Object.assign(section.TLS, overrides);
    return section;
  }

  const serverMaterial = { cert: '', key: '' };
  const clientMaterial = { cert: '', key: '' };

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'archinest-tls-'));
    Object.assign(serverMaterial, generate('server'));
    Object.assign(clientMaterial, generate('client'));
    server = createServer(
      {
        cert: readFileSync(serverMaterial.cert),
        key: readFileSync(serverMaterial.key),
        requestCert: true,
        rejectUnauthorized: false,
        ca: readFileSync(clientMaterial.cert),
      },
      (request, response) => {
        const socket = request.socket as unknown as { getPeerCertificate(): { subject?: unknown } };
        seenClientCerts.push(socket.getPeerCertificate().subject !== undefined);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ issuer: 'https://tls-test' }));
      },
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  });

  it('rejects an untrusted certificate by default', async () => {
    const adapter = new KeycloakAdapter(config({}));

    await expect(adapter.oidc.getWellKnownConfiguration()).rejects.toBeInstanceOf(KeycloakUnavailableError);
    adapter.onModuleDestroy();
  });

  it('accepts it when verification is disabled', async () => {
    const adapter = new KeycloakAdapter(config({ VERIFY_SSL: false }));

    expect(await adapter.oidc.getWellKnownConfiguration()).toEqual({ issuer: 'https://tls-test' });
    adapter.onModuleDestroy();
  });

  it('accepts it when the certificate is pinned as the CA', async () => {
    const adapter = new KeycloakAdapter(config({ VERIFY_SSL: serverMaterial.cert }));

    expect((await adapter.check()).status).toBe('up');
    adapter.onModuleDestroy();
  });

  it('presents a client certificate for mutual TLS', async () => {
    seenClientCerts.length = 0;
    const adapter = new KeycloakAdapter(
      config({ VERIFY_SSL: serverMaterial.cert, CLIENT_CERT_FILE: clientMaterial.cert, CLIENT_KEY_FILE: clientMaterial.key }),
    );
    await adapter.oidc.getWellKnownConfiguration();
    adapter.onModuleDestroy();

    const without = new KeycloakAdapter(config({ VERIFY_SSL: serverMaterial.cert }));
    await without.oidc.getWellKnownConfiguration();
    without.onModuleDestroy();

    expect(seenClientCerts).toEqual([true, false]);
  });
});
