import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue, StatementSync } from 'node:sqlite';
import { namedSqliteError } from './sqlite-codes.js';

export interface NodeSqliteSettings {
  foreignKeys: boolean;
  busyTimeoutMs: number;
}

function guarded<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw namedSqliteError(error);
  }
}

export interface NodeSqliteStatement {
  reader: boolean;
  all(...parameters: unknown[]): unknown[];
  run(...parameters: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

function wrap(statement: StatementSync): NodeSqliteStatement {
  return {
    reader: statement.columns().length > 0,
    all: (...parameters) =>
      guarded(() => statement.all(...(parameters as SQLInputValue[])).map((row) => ({ ...row }))),
    run: (...parameters) => guarded(() => statement.run(...(parameters as SQLInputValue[]))),
  };
}

export function nodeSqliteDriver(settings: NodeSqliteSettings): new (path: string) => object {
  return class NodeSqliteDatabase {
    private readonly database: DatabaseSync;

    constructor(path: string) {
      this.database = guarded(() => new DatabaseSync(path));
      this.database.exec(`PRAGMA busy_timeout = ${settings.busyTimeoutMs}`);
      this.database.exec(`PRAGMA foreign_keys = ${settings.foreignKeys ? 'ON' : 'OFF'}`);
    }

    prepare(sql: string): NodeSqliteStatement {
      return guarded(() => wrap(this.database.prepare(sql)));
    }

    exec(sql: string): void {
      guarded(() => this.database.exec(sql));
    }

    pragma(source: string): unknown[] {
      const statement = source === 'foreign_keys = ON' && !settings.foreignKeys ? 'foreign_keys = OFF' : source;
      return this.prepare(`PRAGMA ${statement}`).all();
    }

    close(): void {
      this.database.close();
    }
  };
}
