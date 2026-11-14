export enum EnvironmentType {
  Local = 'local',
  Test = 'test',
  Development = 'development',
  Staging = 'staging',
  Production = 'production',
}

export class AppConfigSection {
  NAME = 'app';
  VERSION = '0.0.0';
  ENVIRONMENT: EnvironmentType = EnvironmentType.Local;

  validate(): string[] {
    const allowed: string[] = Object.values(EnvironmentType);
    return allowed.includes(this.ENVIRONMENT)
      ? []
      : [`APP__ENVIRONMENT must be one of ${allowed.join(', ')}`];
  }
}
