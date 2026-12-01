export enum LogLevel {
  Fatal = 'fatal',
  Error = 'error',
  Warn = 'warn',
  Info = 'info',
  Debug = 'debug',
  Trace = 'trace',
}

export class LoggingConfigSection {
  LEVEL: LogLevel = LogLevel.Info;
  JSON = false;

  validate(): string[] {
    const allowed: string[] = Object.values(LogLevel);
    return allowed.includes(this.LEVEL)
      ? []
      : [`LOGGING__LEVEL must be one of ${allowed.join(', ')}`];
  }
}
