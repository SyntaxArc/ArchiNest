const UPDATE_STATEMENT = /^\s*update\s/i;
const TRUNCATED_ASSIGNMENT = /(`(?:[^`]|``)+` = )CURRENT_TIMESTAMP(?![\w(])/g;

export function withMicrosecondTimestamps(sql: string): string {
  return UPDATE_STATEMENT.test(sql) ? sql.replace(TRUNCATED_ASSIGNMENT, '$1CURRENT_TIMESTAMP(6)') : sql;
}
