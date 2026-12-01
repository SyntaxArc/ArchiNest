import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const oxlint = join(dirname(require.resolve('oxlint/package.json')), 'bin', 'oxlint');
const cwd = join(root, 'fixtures', 'violations');

const result = spawnSync(process.execPath, [oxlint, '-c', join(root, '.oxlintrc.json'), '-f', 'json', 'src'], {
  cwd,
  encoding: 'utf8',
});
const start = result.stdout.indexOf('{');
if (start === -1) {
  console.error(`oxlint produced no JSON:\n${result.stdout}${result.stderr}`);
  process.exit(1);
}
const diagnostics = JSON.parse(result.stdout.slice(start)).diagnostics;
const failures = [];

if (result.status === 0) failures.push('fixtures/violations must fail to lint but exited with 0');

const expectations = JSON.parse(readFileSync(join(cwd, 'expectations.json'), 'utf8'));
const byFile = new Map();
for (const diagnostic of diagnostics) {
  const list = byFile.get(diagnostic.filename) ?? [];
  list.push(diagnostic);
  byFile.set(diagnostic.filename, list);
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
console.log(`violations fixture fails as intended: ${Object.keys(expectations).length} files, ${diagnostics.length} diagnostics`);
