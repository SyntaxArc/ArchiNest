import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { Then, When } from '@cucumber/cucumber';
import type { ScenarioContext } from '../scenario_context.js';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '..', '..');

interface Manifest {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

const PROBE = `
import { registerHooks } from 'node:module';
const seen = new Set();
registerHooks({ resolve(specifier, context, next) { seen.add(specifier); return next(specifier, context); } });
const core = await import('@archinest/core');
const sample = new core.NotFoundError();
console.log(JSON.stringify({ seen: [...seen], error: [sample instanceof core.BaseError, sample instanceof Error, sample.code] }));
`;

async function manifest(name: string): Promise<Manifest> {
  return JSON.parse(await readFile(resolve(root, 'packages', name, 'package.json'), 'utf8')) as Manifest;
}

function names(text: string): string[] {
  return text.split(',').map((name) => name.trim());
}

When('the core package is imported in a fresh process', async function (this: ScenarioContext) {
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', PROBE], { cwd: root, timeout: 60_000 });
  this.store('optional-probe', JSON.parse(stdout) as { seen: string[]; error: [boolean, boolean, string] });
});

Then('the process should not have loaded any of the packages {string}', function (this: ScenarioContext, list: string) {
  const { seen } = this.require<{ seen: string[] }>('optional-probe');
  for (const name of names(list)) {
    const loaded = seen.filter((specifier) => specifier === name || specifier.startsWith(`${name}/`));
    assert.deepEqual(loaded, [], `${name} was loaded`);
  }
});

Then('the core error classes should be constructible in the fresh process', function (this: ScenarioContext) {
  const { error } = this.require<{ error: [boolean, boolean, string] }>('optional-probe');
  assert.deepEqual([error[0], error[1]], [true, true]);
  assert.ok(error[2].length > 0);
});

Then('the {word} package should depend on {string}', async function (this: ScenarioContext, pkg: string, dependency: string) {
  const { dependencies = {}, peerDependencies = {} } = await manifest(pkg);
  assert.ok(dependency in dependencies || dependency in peerDependencies, `${pkg} does not declare ${dependency}`);
});

Then('the core package should not depend on {string}', async function (this: ScenarioContext, dependency: string) {
  const { dependencies = {}, peerDependencies = {} } = await manifest('core');
  assert.ok(!(dependency in dependencies) && !(dependency in peerDependencies));
});

Then('the observability package should declare {string} as an optional peer dependency', async function (this: ScenarioContext, name: string) {
  const { peerDependencies = {}, peerDependenciesMeta = {} } = await manifest('observability');
  assert.ok(name in peerDependencies);
  assert.equal(peerDependenciesMeta[name]?.optional, true);
});
