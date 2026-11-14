import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const databaseUrl = process.env.ARCHINEST_TEST_DATABASE_URL;
if (databaseUrl === undefined) {
  console.log('skipped: ARCHINEST_TEST_DATABASE_URL is not set');
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(here, '..', '..');
const build = join(packageRoot, '.esm-build');
const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc');
const typeormCli = require.resolve('typeorm/cli.js');

const url = new URL(databaseUrl);
const env = {
  ...process.env,
  POSTGRES__HOST: url.hostname,
  POSTGRES__PORT: url.port,
  POSTGRES__USERNAME: decodeURIComponent(url.username),
  POSTGRES__PASSWORD: decodeURIComponent(url.password),
  POSTGRES__DATABASE: url.pathname.slice(1),
};

function run(script, args) {
  execFileSync(process.execPath, [script, ...args], { cwd: packageRoot, env, stdio: 'inherit' });
}

rmSync(build, { recursive: true, force: true });
try {
  run(tsc, ['-p', join(here, 'tsconfig.json')]);
  run(typeormCli, ['migration:run', '-d', join(build, 'data-source.js')]);
  try {
    run(join(build, 'main.js'), []);
  } finally {
    run(typeormCli, ['migration:revert', '-d', join(build, 'data-source.js')]);
  }
} finally {
  rmSync(build, { recursive: true, force: true });
}
