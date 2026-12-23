import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { compile, readExamples, root, workspace } from './examples.mjs';

const run = promisify(execFile);
const timeout = 30_000;

const normalise = (text) => text.replaceAll(/\u001b\[\d+m/g, '').split('\n').map((line) => line.trimEnd()).join('\n').trim();

function matches(expected, actual) {
  const pattern = normalise(expected)
    .split('…')
    .map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${pattern}$`).test(normalise(actual));
}

async function execute(example) {
  const file = example.file.replace(/\.ts$/, '.js');
  const place = `${relative(root, example.page)}:${example.line}`;
  try {
    const { stdout } = await run(process.execPath, ['--no-warnings', file], { cwd: dirname(file), timeout, env: { PATH: process.env.PATH, NO_COLOR: '1' } });
    if (matches(example.expected, stdout)) return undefined;
    return `${place}: the output does not match the page\n--- page\n${normalise(example.expected)}\n--- actual\n${normalise(stdout)}`;
  } catch (error) {
    return `${place}: the example failed\n${error.stderr || error.message}`;
  }
}

const filter = process.argv[2];
const examples = readExamples(filter);
const schema = join(root, 'scripts/docs/schema.prisma');
const client = join(workspace, 'generated/prisma/client.ts');
mkdirSync(workspace, { recursive: true });
writeFileSync(join(workspace, 'package.json'), '{ "type": "module" }\n');
if (!existsSync(client) || statSync(client).mtimeMs < statSync(schema).mtimeMs) {
  await run(join(root, 'node_modules/.bin/prisma'), ['generate', '--schema', schema], { cwd: root });
}
for (const page of new Set(examples.map((example) => relative(join(root, 'docs'), example.page).replace(/\.md$/, '')))) {
  rmSync(join(workspace, page), { recursive: true, force: true });
}
const problems = compile(examples, workspace);
const runnable = examples.filter((example) => example.expected !== undefined);
if (problems.length === 0) {
  const queue = [...runnable];
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
    for (let example = queue.shift(); example; example = queue.shift()) {
      const problem = await execute(example);
      if (problem) problems.push(problem);
    }
  }));
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problems in ${examples.length} examples`);
  process.exitCode = 1;
} else console.log(`type-checked ${examples.length} examples and ran ${runnable.length}`);
