import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const site = 'https://syntaxarc.github.io/ArchiNest/';
const repository = 'https://github.com/SyntaxArc/ArchiNest';

const pages = {
  core: { guide: 'tutorials/index', api: 'api_reference/index' },
  elasticsearch: { from: 'tutorials/adapters/elasticsearch', api: 'api_reference/adapters/elasticsearch' },
  email: { from: 'tutorials/adapters/email', api: 'api_reference/adapters/email' },
  grpc: { from: 'tutorials/grpc', api: 'api_reference/grpc' },
  kafka: { from: 'tutorials/adapters/kafka', api: 'api_reference/adapters/kafka' },
  keycloak: { guide: 'tutorials/adapters/keycloak', api: 'api_reference/adapters/keycloak' },
  'lint-config': { from: 'tutorials/architecture_linting', api: 'api_reference/architecture_linting' },
  minio: { from: 'tutorials/adapters/minio', api: 'api_reference/adapters/minio' },
  mysql: { from: 'tutorials/adapters/mysql', api: 'api_reference/adapters/mysql' },
  observability: { guide: 'tutorials/observability', api: 'api_reference/observability' },
  'parsian-ipg': { guide: 'tutorials/adapters/payment_gateways', api: 'api_reference/adapters/payment_gateways' },
  'postgres-prisma': { guide: 'tutorials/adapters/postgres_prisma', api: 'api_reference/adapters/postgres_prisma' },
  'postgres-typeorm': { guide: 'tutorials/adapters/postgres_typeorm', api: 'api_reference/adapters/postgres_typeorm' },
  redis: { guide: 'tutorials/adapters/redis', api: 'api_reference/adapters/redis' },
  'saman-ipg': { guide: 'tutorials/adapters/payment_gateways', api: 'api_reference/adapters/payment_gateways' },
  scylladb: { from: 'tutorials/adapters/scylladb', api: 'api_reference/adapters/scylladb' },
  sqlite: { from: 'tutorials/adapters/sqlite', api: 'api_reference/adapters/sqlite' },
  starrocks: { from: 'tutorials/adapters/starrocks', api: 'api_reference/adapters/starrocks' },
  temporal: { from: 'tutorials/adapters/temporal', api: 'api_reference/adapters/temporal' },
  vault: { from: 'tutorials/adapters/vault', api: 'api_reference/adapters/vault' },
};

const url = (page) => `${site}${page.replace(/(^|\/)index$/, '$1')}`.replace(/\/?$/, '/');

function absoluteLink(page, target) {
  if (/^[a-z]+:/.test(target)) return target;
  const [path, anchor] = target.split('#');
  const hash = anchor === undefined ? '' : `#${anchor}`;
  if (path === '') return hash;
  if (!path.endsWith('.md')) throw new Error(`docs/${page}.md: cannot link to ${target} from a README`);
  return `${url(join(dirname(page), path).replace(/\.md$/, ''))}${hash}`;
}

function convert(page) {
  const source = readFileSync(join(root, 'docs', `${page}.md`), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  const result = [];
  let fence;
  let note = false;
  for (const line of source.split('\n')) {
    if (note && line !== '' && !line.startsWith('    ')) {
      note = false;
      while (result.at(-1) === '>') result.pop();
      result.push('');
    }
    const text = note ? line.slice(4) : line;
    const push = (value) => result.push(note ? `> ${value}`.trimEnd() : value);
    if (fence) {
      if (text.trim() === fence) fence = undefined;
      push(text);
      continue;
    }
    const code = /^\s*(`{3,})([\w-]*)(?: title="([^"]+)")?\s*$/.exec(text);
    if (code) {
      const [, marker, language, title] = code;
      fence = marker;
      if (title) {
        push(title === 'Output' ? 'Output:' : `\`${title}\``);
        push('');
      }
      push(`${marker}${language}`);
      continue;
    }
    const admonition = /^!!! (\w+)(?: "([^"]+)")?$/.exec(text);
    if (admonition) {
      const [, kind, title] = admonition;
      result.push(`> **${title ?? kind[0].toUpperCase() + kind.slice(1)}**`, '>');
      note = true;
      continue;
    }
    if (/^(===|\?\?\?|:::|--8<--)/.test(text)) throw new Error(`docs/${page}.md: "${text}" has no README form`);
    push(text.replaceAll(/\]\(([^)\s]+)\)/g, (_, target) => `](${absoluteLink(page, target)})`));
  }
  const body = result.join('\n').trim();
  const heading = /^# .+\n+/.exec(body);
  if (!heading) throw new Error(`docs/${page}.md: the page has no title`);
  return body.slice(heading[0].length);
}

const linkLine = ({ from, guide, api }) =>
  [
    `[Documentation](${url(from ?? guide)})`,
    `[API reference](${url(api)})`,
    `[Changelog](${url('community/changelog/index')})`,
    `[Issues](${repository}/issues)`,
  ].join(' · ');

function readme(name, entry, requirements) {
  const [intro, ...rest] = convert(entry.from).split(/\n(?=## )/);
  return `<!-- Generated from docs/${entry.from}.md by "npm run docs:readmes". Edit that page instead. -->

# @archinest/${name}

${intro.trim()}

${linkLine(entry)}

Part of [ArchiNest](${repository}), a NestJS port of [ArchiPy](https://github.com/SyntaxArc/ArchiPy). ${requirements}

${rest.join('\n').trim()}

## License

[MIT](${repository}/blob/master/LICENSE)
`.replaceAll(/\n{3,}/g, '\n\n');
}

const check = process.argv.includes('--check');
const problems = [];
for (const name of readdirSync(join(root, 'packages'))) {
  const entry = pages[name];
  const path = join(root, 'packages', name, 'README.md');
  const place = relative(root, path);
  if (!entry) {
    problems.push(`packages/${name}: add the package to scripts/docs/readmes.mjs`);
    continue;
  }
  const { homepage, peerDependencies = {} } = JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8'));
  if (homepage !== url(entry.from ?? entry.guide)) problems.push(`packages/${name}/package.json: homepage must be ${url(entry.from ?? entry.guide)}`);
  const current = readFileSync(path, 'utf8');
  if (!entry.from) {
    if (!current.includes(linkLine(entry))) problems.push(`${place}: this line is missing: ${linkLine(entry)}`);
    if (/\]\((?!https?:|#)/.test(current)) problems.push(`${place}: use absolute links, npm does not resolve relative ones`);
    continue;
  }
  const requirements = `Needs Node 22 or later${'@nestjs/common' in peerDependencies ? ' and NestJS 12. The package is an ES module' : ''}.`;
  const expected = readme(name, entry, requirements);
  if (current === expected) continue;
  if (check) problems.push(`${place}: out of date, run "npm run docs:readmes"`);
  else writeFileSync(path, expected);
}
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else console.log(check ? 'the package READMEs are up to date' : 'wrote the package READMEs');
