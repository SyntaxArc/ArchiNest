import { BaseConfig, buildConfig } from '@archinest/core';
import { buildPostgresUrl } from '@archinest/postgres-prisma';
import { defineConfig } from 'prisma/config';

class PrismaCliConfig extends BaseConfig {}

try {
  process.loadEnvFile('.env');
} catch {}

export default defineConfig({
  schema: 'src/models',
  migrations: { path: 'src/models/migrations' },
  datasource: { url: buildPostgresUrl(buildConfig(PrismaCliConfig).POSTGRES) },
});
