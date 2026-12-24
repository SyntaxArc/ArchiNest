import { Logger } from '@nestjs/common';

export interface DriverErrorReport {
  readonly database?: string;
  readonly code?: string | number;
  readonly message?: string;
  readonly constraint?: string;
  readonly table?: string;
  readonly statement?: string;
}

const STRING_LITERAL = /'(?:[^']|'')*'/g;
const NUMBER_LITERAL = /(?<![\w$.])\d+(?:\.\d+)?(?![\w$])/g;
const MAX_STATEMENT_LENGTH = 500;

export function sanitizeStatement(statement: string): string {
  return statement.replace(STRING_LITERAL, '?').replace(NUMBER_LITERAL, '?').slice(0, MAX_STATEMENT_LENGTH);
}

export function logDriverError(errorClass: { readonly name: string; readonly retryable: boolean }, report: DriverErrorReport): void {
  const logger = new Logger('DatabaseDriver');
  const facts = [
    report.code === undefined ? undefined : `code ${report.code}`,
    report.constraint === undefined ? undefined : `constraint ${report.constraint}`,
    report.table === undefined ? undefined : `table ${report.table}`,
  ].filter((fact) => fact !== undefined);
  const detail = facts.length === 0 ? '' : ` (${facts.join(', ')})`;
  const line = `${errorClass.name} from ${report.database ?? 'the database'}${detail}: ${report.message ?? 'no driver message'}`;
  if (errorClass.retryable) logger.warn(line);
  else logger.error(line);
  if (report.statement !== undefined) logger.debug(`Statement: ${sanitizeStatement(report.statement)}`);
}
