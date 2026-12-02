import { BaseConfig, TypeOrmConfigSection } from '@archinest/core';

export class BillingSection {
  CURRENCY = 'USD';
  RETRIES = 3;

  validate(): string[] {
    return this.RETRIES < 0 ? ['BILLING__RETRIES must not be negative'] : [];
  }
}

export class FeatureConfig extends BaseConfig {}

export class DerivedConfig extends BaseConfig {
  override customize(): void {
    this.APP.NAME = `${this.POSTGRES.DATABASE}-service`;
  }
}

export class BillingConfig extends BaseConfig {
  BILLING = new BillingSection();
}

export class TypeOrmFeatureConfig extends BaseConfig {
  override POSTGRES = new TypeOrmConfigSection();
}

export type ConfigConstructor = new () => BaseConfig;

export const CONFIG_CLASSES = {
  plain: FeatureConfig,
  derived: DerivedConfig,
  billing: BillingConfig,
  typeorm: TypeOrmFeatureConfig,
} as const satisfies Record<string, ConfigConstructor>;

export type ConfigKind = keyof typeof CONFIG_CLASSES;

export function parseSettings(text: string): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const pair of text.split(';')) {
    const entry = pair.trim();
    if (entry === '') continue;
    const separator = entry.indexOf('=');
    settings[entry.slice(0, separator)] = entry.slice(separator + 1);
  }
  return settings;
}

export function settingAt(config: object, path: string): string {
  let cursor: unknown = config;
  for (const segment of path.split('.')) cursor = (cursor as Record<string, unknown>)[segment];
  return Array.isArray(cursor) ? cursor.join(',') : String(cursor);
}
