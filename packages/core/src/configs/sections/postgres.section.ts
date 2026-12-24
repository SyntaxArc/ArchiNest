import { atLeast, defineOptionalNumber, hideFields, setTogether } from './section-fields.js';
import { SqlConfigSection, portIssues } from './sql.section.js';

export const SSL_MODES = ['disable', 'require', 'verify-ca', 'verify-full'] as const;

export type SslMode = (typeof SSL_MODES)[number];

const ISOLATION_LEVELS = ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'] as const;

const DSN_QUERY_FIELDS = {
  sslmode: 'SSL_MODE',
  sslrootcert: 'SSL_ROOT_CERT',
  sslcert: 'SSL_CERT',
  sslkey: 'SSL_KEY',
  application_name: 'APPLICATION_NAME',
  connect_timeout: 'CONNECT_TIMEOUT',
} as const;

function isSslMode(value: string): value is SslMode {
  return (SSL_MODES as readonly string[]).includes(value);
}

function parseDsn(dsn: string): URL | undefined {
  try {
    return new URL(dsn.replace(/^[a-z]+(?:\+[a-z0-9]+)?:/i, 'http:'));
  } catch {
    return undefined;
  }
}

export class PostgresConfigSection extends SqlConfigSection {
  POSTGRES_DSN = '';
  override PORT = 5432;
  override USERNAME = 'postgres';
  override ISOLATION_LEVEL = 'REPEATABLE READ';
  SCHEMA = 'public';
  declare CONNECT_TIMEOUT: number | undefined;
  SSL_MODE: SslMode = 'disable';
  SSL_ROOT_CERT = '';
  SSL_CERT = '';
  SSL_KEY = '';
  APPLICATION_NAME = '';
  declare STATEMENT_TIMEOUT_MS: number | undefined;
  declare LOCK_TIMEOUT_MS: number | undefined;
  declare IDLE_TIMEOUT_MS: number | undefined;
  SLOW_QUERY_MS = 0;

  constructor() {
    super();
    for (const field of ['CONNECT_TIMEOUT', 'STATEMENT_TIMEOUT_MS', 'LOCK_TIMEOUT_MS', 'IDLE_TIMEOUT_MS'] as const) {
      defineOptionalNumber(this, field);
    }
    hideFields(this, ['POSTGRES_DSN']);
  }

  protected override get prefix(): string {
    return 'POSTGRES';
  }

  protected override get isolationLevels(): readonly string[] {
    return ISOLATION_LEVELS;
  }

  resolve(isAssigned: (field: string) => boolean = () => false): void {
    const url = this.POSTGRES_DSN === '' ? undefined : parseDsn(this.POSTGRES_DSN);
    if (url === undefined) return;
    const parts: Record<string, string | number> = {
      HOST: url.hostname.replace(/^\[(.*)\]$/, '$1'),
      PORT: url.port === '' ? 0 : Number(url.port),
      USERNAME: decodeURIComponent(url.username),
      PASSWORD: decodeURIComponent(url.password),
      DATABASE: decodeURIComponent(url.pathname.slice(1)),
    };
    for (const [name, field] of Object.entries(DSN_QUERY_FIELDS)) {
      const value = url.searchParams.getAll(name).at(-1) ?? '';
      if (field === 'SSL_MODE' && !isSslMode(value)) continue;
      parts[field] = field === 'CONNECT_TIMEOUT' ? Math.max(0, Math.trunc(Number(value) || 0)) : value;
    }
    for (const [field, value] of Object.entries(parts)) {
      if (value !== '' && value !== 0 && !isAssigned(field)) Object.assign(this, { [field]: value });
    }
  }

  override validate(): string[] {
    const issues = [
      ...super.validate(),
      ...portIssues(this.prefix, this.PORT),
      ...setTogether(this.prefix, this, 'SSL_CERT', 'SSL_KEY'),
      ...atLeast(this.prefix, this, {
        CONNECT_TIMEOUT: 1,
        STATEMENT_TIMEOUT_MS: 0,
        LOCK_TIMEOUT_MS: 0,
        IDLE_TIMEOUT_MS: 0,
        SLOW_QUERY_MS: 0,
      }),
    ];
    if (this.POSTGRES_DSN !== '' && parseDsn(this.POSTGRES_DSN) === undefined) issues.push('POSTGRES__POSTGRES_DSN must be a connection URL');
    if (this.SCHEMA === '') issues.push('POSTGRES__SCHEMA must not be empty');
    if (!isSslMode(this.SSL_MODE)) issues.push(`POSTGRES__SSL_MODE must be one of ${SSL_MODES.join(', ')}`);
    return issues;
  }
}
