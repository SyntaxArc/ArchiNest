import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2023',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
      module: { type: 'es6' },
    }),
  ],
  resolve: {
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL('./src/', import.meta.url)) }],
  },
  test: {
    include: ['features/**/*.feature.spec.ts'],
    environment: 'node',
    env: { PERSISTENCE__DRIVER: mode === 'typeorm' ? 'typeorm' : 'prisma' },
    testTimeout: 60_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
}));
