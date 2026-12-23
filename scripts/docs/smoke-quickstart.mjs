import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { root, workspace } from './examples.mjs';

const page = readFileSync(join(root, 'docs/getting-started/quickstart.md'), 'utf8');
const directory = join(workspace, 'getting-started/quickstart');

function documented(title) {
  const match = page.match(new RegExp(`\`\`\`json title="${title}"\\n(.+)\\n\`\`\``));
  if (!match) throw new Error(`the quickstart has no "${title}" response`);
  return JSON.parse(match[1]);
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

async function start(environment) {
  const port = await freePort();
  const service = spawn(process.execPath, ['--no-warnings', 'src/main.js'], {
    cwd: directory,
    env: { PATH: process.env.PATH, HTTP__SERVE_PORT: String(port), HTTP__SERVE_HOST: '127.0.0.1', ...environment },
  });
  let log = '';
  service.stdout.on('data', (chunk) => (log += chunk));
  service.stderr.on('data', (chunk) => (log += chunk));
  const register = () =>
    fetch(`http://127.0.0.1:${port}/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'ada@example.com' }),
    });
  const stop = async () => {
    if (service.exitCode !== null) return;
    service.kill();
    await once(service, 'exit');
  };
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (service.exitCode !== null) throw new Error(`the quickstart service stopped\n${log}`);
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) return { register, stop };
    await sleep(100);
  }
  await stop();
  throw new Error(`the quickstart service did not start\n${log}`);
}

function compare(status, expected, response, actual) {
  const wanted = JSON.stringify({ ...expected, ...('uuid' in expected ? { uuid: actual.uuid } : {}) });
  if (response.status === status && wanted === JSON.stringify(actual)) return;
  throw new Error(`expected ${status} ${wanted}\nreceived ${response.status} ${JSON.stringify(actual)}`);
}

rmSync(join(directory, 'my-service.db'), { force: true });
const service = await start({});
try {
  const created = await service.register();
  compare(201, documented('201 Created'), created, await created.json());
  const repeated = await service.register();
  compare(409, documented('409 Conflict'), repeated, await repeated.json());
} finally {
  await service.stop();
}
const persian = await start({ APP__LANGUAGE: 'FA' });
try {
  const { code, message } = await (await persian.register()).json();
  if (code !== 'USER_ALREADY_EXISTS' || !/[\u0600-\u06FF]/.test(message)) throw new Error(`expected a Persian message, received ${message}`);
} finally {
  await persian.stop();
}
console.log('the quickstart service answers as documented');
