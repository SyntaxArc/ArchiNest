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

  protected override isolationIssues(): string[] {
    const level = this.ISOLATION_LEVEL.toUpperCase().replaceAll('_', ' ').trim();
    return level === 'READ COMMITTED' ? [] : ['STARROCKS__ISOLATION_LEVEL must be READ COMMITTED'];
  }
}
