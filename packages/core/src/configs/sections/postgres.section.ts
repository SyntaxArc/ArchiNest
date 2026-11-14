export class PostgresConfigSection {
  HOST = 'localhost';
  PORT = 5432;
  USERNAME = 'postgres';
  PASSWORD = '';
  DATABASE = 'app';
  POOL_SIZE = 10;

  validate(): string[] {
    const issues: string[] = [];
    if (!Number.isInteger(this.PORT) || this.PORT < 1 || this.PORT > 65535) {
      issues.push('POSTGRES__PORT must be an integer between 1 and 65535');
    }
    if (!Number.isInteger(this.POOL_SIZE) || this.POOL_SIZE < 1) {
      issues.push('POSTGRES__POOL_SIZE must be a positive integer');
    }
    return issues;
  }
}
