import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface TlsFiles {
  ca: string;
  serverKey: string;
  serverCertificate: string;
  clientKey: string;
  clientCertificate: string;
  remove(): void;
}

const KEY = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];

export function createTlsFiles(): TlsFiles | undefined {
  const directory = mkdtempSync(join(tmpdir(), 'archinest-tls-'));
  const file = (name: string): string => join(directory, name);
  const openssl = (...args: string[]): void => {
    execFileSync('openssl', args, { stdio: 'ignore' });
  };
  const issue = (name: string, subject: string, extensions: string): void => {
    writeFileSync(file(`${name}.ext`), extensions);
    openssl('req', '-new', ...KEY, '-subj', subject, '-keyout', file(`${name}.key`), '-out', file(`${name}.csr`));
    openssl(
      'x509', '-req', '-days', '2', '-in', file(`${name}.csr`), '-CA', file('ca.pem'), '-CAkey', file('ca.key'),
      '-CAcreateserial', '-extfile', file(`${name}.ext`), '-out', file(`${name}.pem`),
    );
  };
  const remove = (): void => rmSync(directory, { recursive: true, force: true });
  try {
    openssl(
      'req', '-x509', ...KEY, '-days', '2', '-subj', '/CN=archinest-test-ca', '-addext', 'basicConstraints=critical,CA:TRUE',
      '-keyout', file('ca.key'), '-out', file('ca.pem'),
    );
    issue('server', '/CN=localhost', 'subjectAltName=DNS:localhost,IP:127.0.0.1\n');
    issue('client', '/CN=archinest-test-client', 'extendedKeyUsage=clientAuth\n');
  } catch {
    remove();
    return undefined;
  }
  return {
    ca: file('ca.pem'),
    serverKey: file('server.key'),
    serverCertificate: file('server.pem'),
    clientKey: file('client.key'),
    clientCertificate: file('client.pem'),
    remove,
  };
}
