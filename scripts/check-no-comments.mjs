import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const targets = [
  'packages/core/src',
  'packages/postgres-prisma/src',
  'packages/postgres-prisma/test',
  'packages/postgres-typeorm/src',
  'packages/postgres-typeorm/test',
  'packages/redis/src',
  'packages/redis/test',
  'packages/observability/src',
  'packages/observability/test',
  'packages/keycloak/src',
  'packages/keycloak/test',
  'packages/minio/src',
  'packages/kafka/src', 'packages/email/src', 'packages/elasticsearch/src', 'packages/temporal/src',
  'packages/lint-config/rules',
  'packages/lint-config/scripts',
  'packages/lint-config/fixtures',
  'scripts',
  'features',
  'test-support',
  'examples/starter/src',
  'examples/starter/test',
  'examples/starter/features',
];
const extensions = new Set(['.ts', '.js', '.mjs']);

function* walk(directory) {
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === 'generated') continue;
    const path = join(directory, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (extensions.has(extname(name))) yield path;
  }
}

const offenders = [];
for (const target of targets) {
  for (const file of walk(join(root, target))) {
    const text = readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const seen = new Set();
    const visit = (node) => {
      for (const position of [node.getFullStart(), node.getEnd()]) {
        if (seen.has(position)) continue;
        seen.add(position);
        const ranges = [
          ...(ts.getLeadingCommentRanges(text, position) ?? []),
          ...(ts.getTrailingCommentRanges(text, position) ?? []),
        ];
        for (const range of ranges) {
          const { line } = source.getLineAndCharacterOfPosition(range.pos);
          offenders.push(`${relative(root, file)}:${line + 1}`);
        }
      }
      node.getChildren(source).forEach(visit);
    };
    visit(source);
  }
}

const featureDirectory = join(root, 'features');
for (const name of readdirSync(featureDirectory)) {
  if (extname(name) !== '.feature') continue;
  const lines = readFileSync(join(featureDirectory, name), 'utf8').split('\n');
  lines.forEach((line, index) => {
    if (line.trimStart().startsWith('#')) offenders.push(`features/${name}:${index + 1}`);
  });
}

if (offenders.length > 0) {
  console.error(`source files must carry no comments:\n${offenders.join('\n')}`);
  process.exit(1);
}
console.log('no comments in source files');
