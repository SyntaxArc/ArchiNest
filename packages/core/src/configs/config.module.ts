import { Global, Module } from '@nestjs/common';
import type { DynamicModule, OptionalFactoryDependency } from '@nestjs/common';
import { ConfigModule as NestConfigModule } from '@nestjs/config';
import { BaseConfig, readConfig } from './base.config.js';
import type { ConfigClass } from './base.config.js';
import type { ConfigSources } from './config-sources.js';

export const GLOBAL_CONFIG: OptionalFactoryDependency = { token: BaseConfig, optional: true };

let assembling: Promise<unknown> | undefined;

export function resolveConfig(config?: BaseConfig): BaseConfig {
  return config ?? BaseConfig.globalConfig();
}

export async function readyConfig(config?: BaseConfig): Promise<BaseConfig> {
  if (config !== undefined) return config;
  await assembling;
  return BaseConfig.globalConfig();
}

async function assemble<T extends BaseConfig>(source: ConfigClass<T> | T, sources: ConfigSources): Promise<DynamicModule> {
  const pending = typeof source === 'function' ? readConfig(source, sources) : source;
  const config = BaseConfig.setGlobal(pending instanceof Promise ? await pending : pending);
  const ConfigType = config.constructor as ConfigClass<T>;
  const aliases = (ConfigType as unknown) === BaseConfig ? [] : [ConfigType];
  return {
    module: ConfigModule,
    imports: [
      NestConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        skipProcessEnv: true,
        load: [() => config as unknown as Record<string, unknown>],
      }),
    ],
    providers: [{ provide: BaseConfig, useValue: config }, ...aliases.map((provide) => ({ provide, useExisting: BaseConfig }))],
    exports: [BaseConfig, ...aliases],
  };
}

@Global()
@Module({
  providers: [{ provide: BaseConfig, useFactory: () => BaseConfig.globalConfig() }],
  exports: [BaseConfig],
})
export class ConfigModule {
  static forRoot<T extends BaseConfig = BaseConfig>(source?: ConfigClass<T> | T, sources: ConfigSources = {}): Promise<DynamicModule> {
    const module = assemble(source ?? BaseConfig, sources);
    module.catch(() => undefined);
    assembling = module;
    return module;
  }
}
