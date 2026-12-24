import { defineOptionalNumber } from './section-fields.js';
import { SqlConfigSection } from './sql.section.js';

const ISOLATION_LEVELS = ['READ UNCOMMITTED', 'SERIALIZABLE'] as const;

export class SQLiteConfigSection extends SqlConfigSection {
  override DATABASE = ':memory:';
  override HOST = '';
  declare TIMEOUT: number | undefined;
  FOREIGN_KEYS = false;

  constructor() {
    super();
    defineOptionalNumber(this, 'TIMEOUT');
  }

  protected override get prefix(): string {
    return 'SQLITE';
  }

  protected override get isolationLevels(): readonly string[] {
    return ISOLATION_LEVELS;
  }

  override validate(): string[] {
    const issues = super.validate();
    if (this.DATABASE === '') issues.push('SQLITE__DATABASE must not be empty');
    if (this.TIMEOUT !== undefined && !(this.TIMEOUT >= 0)) issues.push('SQLITE__TIMEOUT must not be negative');
    return issues;
  }
}
