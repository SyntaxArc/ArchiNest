import { readFileSync } from 'node:fs';
import type { PostgresConfigSection } from '../../configs/sections/postgres.section.js';

export interface PostgresTlsOptions {
  rejectUnauthorized: boolean;
  checkServerIdentity?: () => undefined;
  ca?: Buffer;
  cert?: Buffer;
  key?: Buffer;
}

export type PostgresTlsSettings = Partial<
  Pick<PostgresConfigSection, 'SSL_MODE' | 'SSL_ROOT_CERT' | 'SSL_CERT' | 'SSL_KEY'>
>;

export function readPemFile(path: string | undefined): Buffer | undefined {
  return path === undefined || path === '' ? undefined : readFileSync(path);
}

export function postgresTlsOptions(config: PostgresTlsSettings): false | PostgresTlsOptions {
  const mode = config.SSL_MODE ?? 'disable';
  if (mode === 'disable') return false;
  const ca = readPemFile(config.SSL_ROOT_CERT);
  const cert = readPemFile(config.SSL_CERT);
  const key = readPemFile(config.SSL_KEY);
  return {
    rejectUnauthorized: mode === 'verify-ca' || mode === 'verify-full',
    ...(mode === 'verify-ca' ? { checkServerIdentity: () => undefined } : {}),
    ...(ca === undefined ? {} : { ca }),
    ...(cert === undefined ? {} : { cert }),
    ...(key === undefined ? {} : { key }),
  };
}
