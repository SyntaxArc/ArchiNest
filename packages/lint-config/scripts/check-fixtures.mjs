import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const oxlint = join(dirname(require.resolve('oxlint/package.json')), 'bin', 'oxlint');
const config = join(root, 'oxlintrc.base.json');

function lint(fixture) {
  const cwd = join(root, 'fixtures', fixture);
  const result = spawnSync(process.execPath, [oxlint, '-c', config, '-f', 'json', 'src'], {
    cwd,
    encoding: 'utf8',
  });
  const start = result.stdout.indexOf('{');
  if (start === -1) {
    throw new Error(`oxlint produced no JSON for fixture "${fixture}":\n${result.stdout}${result.stderr}`);
  }
  return { status: result.status, diagnostics: JSON.parse(result.stdout.slice(start)).diagnostics };
}

const failures = [];

const clean = lint('clean');
if (clean.status !== 0 || clean.diagnostics.length > 0) {
  failures.push(`fixtures/clean must lint clean, got ${clean.diagnostics.length} diagnostics:`);
  for (const d of clean.diagnostics) failures.push(`  ${d.filename}: ${d.code} ${d.message}`);
}

const violations = lint('violations');
if (violations.status === 0) failures.push('fixtures/violations must fail to lint but exited with 0');

const expectations = JSON.parse(readFileSync(join(root, 'fixtures', 'violations', 'expectations.json'), 'utf8'));
const byFile = new Map();
for (const d of violations.diagnostics) {
  const list = byFile.get(d.filename) ?? [];
  list.push(d);
  byFile.set(d.filename, list);
}

for (const [file, expected] of Object.entries(expectations)) {
  const found = byFile.get(file) ?? [];
  for (const [code, fragment] of expected) {
    const hit = found.some((d) => d.code === code && `${d.message} ${d.help ?? ''}`.includes(fragment));
    if (!hit) failures.push(`${file}: expected ${code} mentioning "${fragment}"`);
  }
}

for (const [file, found] of byFile) {
  if (!(file in expectations)) {
    failures.push(`${file}: unexpected diagnostics ${found.map((d) => d.code).join(', ')}`);
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(`architecture fixtures ok: clean passes, ${Object.keys(expectations).length} violating files all fail as expected`);
