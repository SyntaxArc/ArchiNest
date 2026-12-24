import { LogLevel } from './sections/logging.section.js';

export enum EnvironmentType {
  Production = 'PRODUCTION',
  Staging = 'STAGING',
  Beta = 'BETA',
  Alpha = 'ALPHA',
  Test = 'TEST',
  Dev = 'DEV',
  Local = 'LOCAL',
}

export function isLocalEnvironment(environment: EnvironmentType): boolean {
  return environment === EnvironmentType.Local;
}

export function isDevEnvironment(environment: EnvironmentType): boolean {
  return environment === EnvironmentType.Dev;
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
