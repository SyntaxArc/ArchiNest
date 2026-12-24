import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { KeycloakModule } from '@archinest/keycloak';

@Module({})
export class IdentityModule {
  static register(override?: DynamicModule): DynamicModule {
    return { module: IdentityModule, imports: [override ?? KeycloakModule.forRoot({ registerGuards: true })] };
  }
}
