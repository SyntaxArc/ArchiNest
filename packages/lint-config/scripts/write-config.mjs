#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = join(dirname(fileURLToPath(import.meta.url)), '..', 'oxlintrc.base.json');
const target = process.argv[2] ?? '.oxlintrc.json';
const preset = JSON.parse(readFileSync(base, 'utf8'));

const config = {
  extends: [relative(dirname(join(process.cwd(), target)), base).split('\\').join('/')],
  settings: preset.settings,
};

writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`);
console.log(`wrote ${target}`);
