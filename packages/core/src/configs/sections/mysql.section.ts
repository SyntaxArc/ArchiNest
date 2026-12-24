import { atLeast, defineOptionalNumber, setTogether } from './section-fields.js';
import { SqlConfigSection, portIssues } from './sql.section.js';

export const MYSQL_SSL_MODES = ['', 'required', 'verify_ca', 'verify_identity'] as const;

export type MySQLSslMode = (typeof MYSQL_SSL_MODES)[number];

const ISOLATION_LEVELS = ['READ UNCOMMITTED', 'READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'] as const;

export class MySQLConfigSection extends SqlConfigSection {
  override PORT = 3306;
  override USERNAME = 'root';
  override ISOLATION_LEVEL = 'REPEATABLE READ';
  SSL_MODE: MySQLSslMode = '';
  SSL_CA = '';
  SSL_CERT = '';
  SSL_KEY = '';
  declare CONNECT_TIMEOUT: number | undefined;
  declare STATEMENT_TIMEOUT_MS: number | undefined;
  declare LOCK_WAIT_TIMEOUT_SECONDS: number | undefined;

  constructor() {
    super();
    for (const field of ['CONNECT_TIMEOUT', 'STATEMENT_TIMEOUT_MS', 'LOCK_WAIT_TIMEOUT_SECONDS'] as const) {
      defineOptionalNumber(this, field);
    }
  }

  protected override get prefix(): string {
    return 'MYSQL';
  }

  protected override get isolationLevels(): readonly string[] {
    return ISOLATION_LEVELS;
  }

  override validate(): string[] {
    const { prefix } = this;
    const issues = [
      ...super.validate(),
      ...portIssues(prefix, this.PORT),
      ...setTogether(prefix, this, 'SSL_CERT', 'SSL_KEY'),
      ...atLeast(prefix, this, { CONNECT_TIMEOUT: 1, STATEMENT_TIMEOUT_MS: 0, LOCK_WAIT_TIMEOUT_SECONDS: 1 }),
    ];
    if (!(MYSQL_SSL_MODES as readonly string[]).includes(this.SSL_MODE)) {
      issues.push(`${prefix}__SSL_MODE must be empty or one of ${MYSQL_SSL_MODES.slice(1).join(', ')}`);
    }
    if (this.SSL_MODE === '' && (this.SSL_CA !== '' || this.SSL_CERT !== '' || this.SSL_KEY !== '')) {
      issues.push(`${prefix}__SSL_MODE is required when TLS files are set`);
    }
    return issues;
  }
}
