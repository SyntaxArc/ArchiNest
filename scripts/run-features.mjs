import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const cucumber = fileURLToPath(new URL('../node_modules/@cucumber/cucumber/bin/cucumber.js', import.meta.url));
const prisma = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
const arguments_ = process.argv.slice(2);

const fixtures = new URL('../packages/postgres-prisma/test/fixtures/', import.meta.url);
const schema = fileURLToPath(new URL('schema.prisma', fixtures));
const client = fileURLToPath(new URL('generated/client.ts', fixtures));
const stale = !existsSync(client) || statSync(client).mtimeMs < statSync(schema).mtimeMs;

if (stale) {
  const generated = spawnSync(
    process.execPath,
    [prisma, 'generate', '--config', 'packages/postgres-prisma/test/fixtures/prisma.config.ts'],
    { stdio: 'ignore' },
  );
  if (generated.status !== 0) {
    console.error('prisma generate failed for the test fixtures');
    process.exit(generated.status ?? 1);
  }
}

const explicit = arguments_.some((argument) => argument === '--parallel' || argument.startsWith('--parallel='));
const workers = Number(process.env.FEATURES_WORKERS ?? Math.min(3, availableParallelism()));
const parallel = explicit || workers < 2 ? [] : ['--parallel', String(workers)];

const selected = arguments_.some((argument) => /\.feature(:\d+)*$/.test(argument));
const paths = selected ? [] : ['features/*.feature'];

const child = spawn(process.execPath, ['--import', 'tsx', cucumber, ...parallel, ...paths, ...arguments_], {
  stdio: 'inherit',
  env: { ...process.env, TSX_TSCONFIG_PATH: 'tsconfig.test.json' },
});
child.on('exit', (code, signal) => process.exit(code ?? (signal === null ? 1 : 128)));
