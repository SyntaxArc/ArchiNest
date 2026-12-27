import { BaseConfig, LanguageType } from '@archinest/core';

export class AppConfig extends BaseConfig {
  override APP_NAME = 'user-service';
  override LANGUAGE = LanguageType.En;
}
