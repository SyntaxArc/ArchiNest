import { MySQLConfigSection } from './mysql.section.js';

export class StarRocksConfigSection extends MySQLConfigSection {
  override PORT = 9030;
  override ISOLATION_LEVEL = 'READ COMMITTED';
  CATALOG = '';

  constructor() {
    super();
    this.CONNECT_TIMEOUT = 10;
  }

  protected override get prefix(): string {
    return 'STARROCKS';
  }

  protected override get isolationLevels(): readonly string[] {
    return ['READ COMMITTED'];
  }

  protected override isolationIssues(): string[] {
    return this.normalizedIsolationLevel === 'READ COMMITTED' ? [] : ['STARROCKS__ISOLATION_LEVEL must be READ COMMITTED'];
  }
}
