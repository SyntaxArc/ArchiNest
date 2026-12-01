import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { KeycloakModule } from '@archinest/keycloak';
import { AppConfig } from '../app.config.js';
import { AppConfigModule } from './config.module.js';

@Module({})
export class IdentityModule {
  static register(override?: DynamicModule): DynamicModule {
    return {
      module: IdentityModule,
      imports: [
        override ??
          KeycloakModule.forRootAsync({
            imports: [AppConfigModule],
            inject: [AppConfig],
            useFactory: (config: AppConfig) => config.KEYCLOAK,
            registerGuards: true,
          }),
      ],
    };
  }
}
