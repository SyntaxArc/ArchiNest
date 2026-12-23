import { MySQLConfigSection } from './mysql.section.js';

export class StarRocksConfigSection extends MySQLConfigSection {
  override PORT = 9030;
  override DATABASE = 'app';
  override CONNECT_TIMEOUT_MS = 10000;
  override ISOLATION_LEVEL = 'READ COMMITTED';
  CATALOG = '';

  protected override get prefix(): string {
    return 'STARROCKS';
  }

  override validate(): string[] {
    const issues = super.validate();
    if (this.ISOLATION_LEVEL.toUpperCase().replaceAll('_', ' ').trim() !== 'READ COMMITTED') {
      issues.push('STARROCKS__ISOLATION_LEVEL must be READ COMMITTED');
    }
    return issues;
  }
}
