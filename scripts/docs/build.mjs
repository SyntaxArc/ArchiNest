import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const requirement = readFileSync(join(here, 'requirements.txt'), 'utf8').trim();

function run(command, args) {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, NO_COLOR: '1' } });
  if (error?.code === 'ENOENT') return undefined;
  return status ?? 1;
}

function zensical(...args) {
  const status = run(process.env.ZENSICAL ?? 'zensical', args) ?? run('uvx', ['--from', requirement, 'zensical', ...args]);
  if (status !== undefined) return status;
  console.error(`install the site generator first: pip install -r scripts/docs/requirements.txt, or install uv`);
  return 1;
}

const step = (status) => {
  if (status !== 0) process.exit(status);
};

step(run(process.execPath, [join(here, 'generate-api.mjs')]));
if (process.argv.includes('--serve')) step(zensical('serve'));
else {
  step(zensical('build', '--clean', '--strict'));
  step(run(process.execPath, [join(here, 'check-site.mjs')]));
}
