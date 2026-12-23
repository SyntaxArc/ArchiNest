import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const site = join(root, 'site');
const docs = join(root, 'docs');
const origin = 'https://syntaxarc.github.io';
const base = '/ArchiNest/';
const missingPage = `${origin}${base}missing/deep/page/`;
const problems = [];

function* files(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.name.endsWith('.html')) yield path;
  }
}

for (const entry of readdirSync(docs, { recursive: true })) {
  const path = entry.replaceAll('\\', '/');
  if (!path.endsWith('.md')) continue;
  const page = path.replace(/(?:^|\/)index\.md$/, '').replace(/\.md$/, '');
  if (!existsSync(join(site, page, 'index.html'))) problems.push(`docs/${path}: no page was built, check its front matter`);
}

const decode = (text) => text.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'");
const attributes = (html, name) => [...html.matchAll(new RegExp(`<[^>]*\\s${name}="([^"]*)"`, 'g'))].map(([, value]) => decode(value));

const pages = new Map();
for (const file of files(site)) {
  const html = readFileSync(file, 'utf8');
  pages.set(file, { html, ids: attributes(html, 'id') });
}

function locate(url) {
  const path = decodeURIComponent(url.pathname.slice(base.length));
  const file = join(site, path);
  return existsSync(file) && statSync(file).isDirectory() ? join(file, 'index.html') : file;
}

for (const [file, { html, ids }] of pages) {
  const name = relative(site, file);
  const address = name === '404.html' ? missingPage : `${origin}${base}${name.replace(/index\.html$/, '')}`;
  const repeated = ids.filter((id, index) => !id.startsWith('__') && ids.indexOf(id) !== index);
  if (repeated.length > 0) problems.push(`${name}: repeated anchors ${[...new Set(repeated)].join(', ')}`);
  for (const target of new Set([...attributes(html, 'href'), ...attributes(html, 'src')])) {
    const url = new URL(target, address);
    if (url.origin !== origin || !url.pathname.startsWith(base)) continue;
    const destination = target.startsWith('#') ? file : locate(url);
    if (!existsSync(destination)) problems.push(`${name}: ${target} does not exist`);
    else if (url.hash.length > 1 && !url.hash.startsWith('#__')) {
      const known = pages.get(destination)?.ids ?? [];
      if (!known.includes(decodeURIComponent(url.hash.slice(1)))) problems.push(`${name}: ${target} has no such heading`);
    }
  }
  const article = html.split('<article')[1]?.split('</article>')[0] ?? '';
  const text = article.replaceAll(/<(pre|code)\b.*?<\/\1>/gs, '');
  if (/--8&lt;--|--8<--/.test(text)) problems.push(`${name}: an API section was not included`);
  if (/^\s*(?:<p>)?!!! /m.test(text)) problems.push(`${name}: an admonition was not rendered`);
}

const diagrams = (path) => (pages.get(join(site, path, 'index.html'))?.html.match(/<pre class="mermaid"/g) ?? []).length;
for (const path of ['', 'getting-started/concepts', 'getting-started/complete_user_example']) {
  if (diagrams(path) === 0) problems.push(`${path || 'index'}: the Mermaid diagram was not rendered`);
}

if (problems.length > 0) {
  console.error(`${problems.join('\n')}\n\n${problems.length} problems in the built site`);
  process.exitCode = 1;
} else console.log(`checked the links and headings of ${pages.size} pages`);
