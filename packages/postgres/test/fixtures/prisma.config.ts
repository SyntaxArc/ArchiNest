import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'schema.prisma',
  datasource: { url: process.env['ARCHINEST_TEST_DATABASE_URL'] ?? 'postgresql://postgres:postgres@localhost:5432/archinest_test' },
});
