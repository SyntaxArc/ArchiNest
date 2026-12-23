import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function openssl(directory: string, args: string[]): void {
  execFileSync('openssl', args, { cwd: directory, stdio: 'ignore' });
}

export interface CertificateAuthority {
  readonly directory: string;
  remove(): void;
}

export function generateRedisCertificates(): CertificateAuthority {
  const directory = mkdtempSync(join(tmpdir(), 'archinest-redis-tls-'));
  const curve = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  openssl(directory, ['req', '-x509', ...curve, '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '1', '-subj', '/CN=archinest-test-ca']);
  writeFileSync(join(directory, 'server.ext'), 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n');
  writeFileSync(join(directory, 'client.ext'), 'extendedKeyUsage=clientAuth\n');
  for (const [name, subject] of [['server', 'localhost'], ['client', 'archinest-client']] as const) {
    openssl(directory, ['req', '-new', ...curve, '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${subject}`]);
    openssl(directory, [
      'x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial',
      '-out', `${name}.crt`, '-days', '1', '-extfile', `${name}.ext`,
    ]);
  }
  return { directory, remove: () => rmSync(directory, { recursive: true, force: true }) };
}

export function generateServerCertificate(): CertificateAuthority {
  const directory = mkdtempSync(join(tmpdir(), 'archinest-tls-'));
  openssl(directory, [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
    '-keyout', 'key.pem', '-out', 'cert.pem', '-days', '1', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ]);
  return { directory, remove: () => rmSync(directory, { recursive: true, force: true }) };
}
