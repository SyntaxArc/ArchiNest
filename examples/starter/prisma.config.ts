import { BaseConfig } from '@archinest/core';
import { buildPostgresUrl } from '@archinest/postgres-prisma';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'src/models',
  migrations: { path: 'src/models/migrations' },
  datasource: { url: buildPostgresUrl(BaseConfig.load().POSTGRES) },
});
