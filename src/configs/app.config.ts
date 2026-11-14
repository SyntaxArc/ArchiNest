import { BaseConfig, EnvironmentType } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override customize(): void {
    this.HTTP.PROJECT_NAME = 'archinest-starter';
    this.HTTP.RELOAD = this.APP.ENVIRONMENT === EnvironmentType.Local;
  }
}
