import { defineNormalized } from './section-fields.js';

export enum LogLevel {
  Fatal = 'fatal',
  Error = 'error',
  Warn = 'warn',
  Info = 'info',
  Debug = 'debug',
  Trace = 'trace',
}

const LEVEL_ALIASES: Readonly<Record<string, string>> = { warning: LogLevel.Warn, critical: LogLevel.Fatal };

export function normalizeLogLevel(level: string): string {
  const lowered = level.trim().toLowerCase();
  return LEVEL_ALIASES[lowered] ?? lowered;
}

export class LoggingConfigSection {
  LEVEL: LogLevel = LogLevel.Info;
  JSON = false;

  constructor() {
    defineNormalized(this, 'LEVEL', normalizeLogLevel);
  }

  validate(): string[] {
    const allowed: string[] = Object.values(LogLevel);
    return allowed.includes(this.LEVEL)
      ? []
      : [`LOGGING__LEVEL must be one of ${allowed.join(', ')}`];
  }
}
