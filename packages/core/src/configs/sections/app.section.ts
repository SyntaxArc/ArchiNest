import { LanguageType } from '../../models/types/language.type.js';
import { LogLevel } from './logging.section.js';

export enum EnvironmentType {
  Local = 'local',
  Test = 'test',
  Alpha = 'alpha',
  Beta = 'beta',
  Development = 'development',
  Staging = 'staging',
  Production = 'production',
}

export function isLocalEnvironment(environment: EnvironmentType): boolean {
  return environment === EnvironmentType.Local;
}

export function isDevEnvironment(environment: EnvironmentType): boolean {
  return environment === EnvironmentType.Development;
}

export function isTestEnvironment(environment: EnvironmentType): boolean {
  return [EnvironmentType.Beta, EnvironmentType.Alpha, EnvironmentType.Test].includes(environment);
}

export function isProductionEnvironment(environment: EnvironmentType): boolean {
  return !isTestEnvironment(environment) && !isDevEnvironment(environment) && !isLocalEnvironment(environment);
}

export function environmentLogLevel(environment: EnvironmentType): LogLevel {
  if (isProductionEnvironment(environment)) return LogLevel.Warn;
  return isTestEnvironment(environment) ? LogLevel.Info : LogLevel.Debug;
}

export class AppConfigSection {
  NAME = 'app';
  VERSION = '0.0.0';
  ENVIRONMENT: EnvironmentType = EnvironmentType.Local;
  LANGUAGE: LanguageType = LanguageType.FA;

  validate(): string[] {
    const issues: string[] = [];
    const environments: string[] = Object.values(EnvironmentType);
    if (!environments.includes(this.ENVIRONMENT)) {
      issues.push(`APP__ENVIRONMENT must be one of ${environments.join(', ')}`);
    }
    const languages: string[] = Object.values(LanguageType);
    if (!languages.includes(this.LANGUAGE)) issues.push(`APP__LANGUAGE must be one of ${languages.join(', ')}`);
    return issues;
  }
}
