import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const reference = join(root, 'docs/api_reference');
const output = join(root, '.docs-api');
const repository = 'https://github.com/SyntaxArc/ArchiNest/blob/master';
const directive = /^--8<-- "([\w-]+)((?:\/[\w.-]+)*)\.md"$/gm;
const longestDefault = 90;

const posix = (path) => path.replaceAll('\\', '/');

function* markdownFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(path);
    else if (entry.name.endsWith('.md')) yield path;
  }
}

function readDirectives() {
  const sections = [];
  for (const page of markdownFiles(reference)) {
    for (const [, name, path] of readFileSync(page, 'utf8').matchAll(directive)) {
      sections.push({ name, path: path.slice(1), page, symbols: [] });
    }
  }
  return sections;
}

function readPackages() {
  return readdirSync(join(root, 'packages')).flatMap((name) => {
    const manifest = JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8'));
    const entries = Object.entries(manifest.exports)
      .filter(([, target]) => typeof target === 'object' && target.types)
      .map(([subpath, target]) => ({
        specifier: join(manifest.name, subpath),
        file: join(root, 'packages', name, target.types.replace('./dist/', 'src/').replace(/\.d\.ts$/, '.ts')),
      }));
    return entries.length > 0 ? [{ name, entries, source: join(root, 'packages', name, 'src') }] : [];
  });
}

const packages = readPackages();
const base = ts.readConfigFile(join(root, 'tsconfig.base.json'), ts.sys.readFile).config.compilerOptions;
const { options } = ts.convertCompilerOptionsFromJson({ ...base, noEmit: true }, root);
const program = ts.createProgram(packages.flatMap((item) => item.entries.map((entry) => entry.file)), options);
const checker = program.getTypeChecker();
const printer = ts.createPrinter({ removeComments: true });

const print = (node) => printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile());
const hasModifier = (node, kind) => node.modifiers?.some((modifier) => modifier.kind === kind) ?? false;
const isHidden = (member) =>
  hasModifier(member, ts.SyntaxKind.PrivateKeyword) ||
  hasModifier(member, ts.SyntaxKind.ProtectedKeyword) ||
  (member.name && ts.isPrivateIdentifier(member.name)) ||
  ts.isClassStaticBlockDeclaration(member) ||
  ts.isSemicolonClassElement(member);

const reExports = new Map();

function collectReExport(item, exported, symbol) {
  const file = symbol.declarations?.[0]?.getSourceFile().fileName ?? '';
  if (!/\/packages\/[\w-]+\/dist\//.test(posix(file))) return;
  const items = reExports.get(item.name) ?? [];
  if (!items.some(({ name }) => name === exported.name)) items.push({ name: exported.name, symbol });
  reExports.set(item.name, items);
}

function renderReExports(section, symbols) {
  const rows = reExports.get(section.name).map(({ name, symbol }) => {
    const target = byName(symbols, symbol);
    if (!target?.section) throw new Error(`${section.name}: ${name} is re-exported but not documented`);
    return `| \`${name}\` | ${link(target, section.page)} |`;
  });
  return ['| Export | Defined as |', '| --- | --- |', ...rows].join('\n');
}

function collectSymbols() {
  const found = new Map();
  for (const item of packages) {
    for (const entry of item.entries) {
      const module = checker.getSymbolAtLocation(program.getSourceFile(entry.file));
      if (!module) continue;
      for (const exported of checker.getExportsOfModule(module)) {
        const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
        const declarations = (symbol.declarations ?? []).filter((node) =>
          posix(node.getSourceFile().fileName).startsWith(`${posix(item.source)}/`),
        );
        if (declarations.length === 0) collectReExport(item, exported, symbol);
        if (declarations.length === 0 || found.has(symbol)) continue;
        const file = declarations[0].getSourceFile().fileName;
        found.set(symbol, {
          symbol,
          declarations,
          name: exported.name,
          package: item.name,
          specifier: entry.specifier,
          path: posix(relative(item.source, file)).replace(/\.ts$/, ''),
        });
      }
    }
  }
  return found;
}

function assign(symbols, sections) {
  const missing = [];
  for (const item of symbols.values()) {
    const matches = sections
      .filter((section) => section.name === item.package)
      .filter((section) => section.path === '' || item.path === section.path || item.path.startsWith(`${section.path}/`))
      .sort((left, right) => right.path.length - left.path.length);
    if (matches.length === 0) missing.push(`${item.specifier}: ${item.name} (${item.path})`);
    else {
      item.section = matches[0];
      matches[0].symbols.push(item);
    }
  }
  return missing;
}

const anchor = (item, member) => [item.package, item.name, member].filter(Boolean).join('.');

function link(item, from) {
  const target = item.section.page;
  const path = target === from ? '' : posix(relative(dirname(from), target));
  return `[\`${item.name}\`](${path}#${anchor(item)})`;
}

const code = (text) => `\`\`\`ts\n${text}\n\`\`\``;

function returnType(node) {
  if (node.type) return print(node.type);
  const signature = checker.getSignatureFromDeclaration(node);
  const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;
  return checker.typeToString(checker.getReturnTypeOfSignature(signature), node, flags);
}

function parameters(node) {
  const items = node.parameters.map((parameter) =>
    print(ts.factory.updateParameterDeclaration(
      parameter,
      undefined,
      parameter.dotDotDotToken,
      parameter.name,
      parameter.questionToken,
      parameter.type,
      parameter.initializer,
    )),
  );
  const line = items.join(', ');
  return line.length > 80 ? `(\n  ${items.join(',\n  ')},\n)` : `(${line})`;
}

const typeParameters = (node) =>
  node.typeParameters?.length ? `<${node.typeParameters.map(print).join(', ')}>` : '';

function prefix(node) {
  const words = [
    [ts.SyntaxKind.StaticKeyword, 'static'],
    [ts.SyntaxKind.AbstractKeyword, 'abstract'],
    [ts.SyntaxKind.ReadonlyKeyword, 'readonly'],
  ];
  return words.filter(([kind]) => hasModifier(node, kind)).map(([, word]) => `${word} `).join('');
}

function defaultValue(node) {
  if (!node.initializer || ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) return '';
  const text = node.initializer.getText();
  return text.length <= longestDefault && !text.includes('\n') ? ` = ${text}` : '';
}

function propertyType(node) {
  if (node.type) return print(node.type);
  const type = checker.getTypeAtLocation(node.name);
  const text = checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation);
  return text.length > 400 ? checker.typeToString(type, node) : text;
}

function property(node, name) {
  return `${prefix(node)}${name}${node.questionToken ? '?' : ''}: ${propertyType(node)}${defaultValue(node)};`;
}

const callable = (node, name) =>
  `${prefix(node)}${name}${node.questionToken ? '?' : ''}${typeParameters(node)}${parameters(node)}: ${returnType(node)};`;

const overloads = (nodes) => (nodes.length > 1 ? nodes.filter((node) => !node.body || nodes.length === 1) : nodes);

function classMembers(node, symbols, seen = new Set()) {
  const own = node.members.filter((member) => !isHidden(member));
  const names = new Set(own.map((member) => member.name?.getText()).filter(Boolean));
  const members = own.filter((member) => !member.name || !seen.has(member.name.getText()));
  const heritage = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword);
  const parent = heritage && checker.getTypeAtLocation(heritage.types[0]).symbol;
  const declaration = parent?.declarations?.find(ts.isClassDeclaration);
  if (!declaration || symbols.has(parent) || declaration.getSourceFile().isDeclarationFile) return members;
  const inherited = classMembers(declaration, symbols, new Set([...seen, ...names]));
  const hasConstructor = members.some(ts.isConstructorDeclaration);
  return [...members, ...inherited.filter((member) => !(hasConstructor && ts.isConstructorDeclaration(member)))];
}

function heading(node, name) {
  const heritage = node.heritageClauses?.map((clause) => ` ${print(clause).trim()}`).join('') ?? '';
  return `${name}${typeParameters(node)}${heritage}`;
}

function parentLinks(node, symbols, page) {
  const links = [];
  for (const clause of node.heritageClauses ?? []) {
    for (const type of clause.types) {
      const symbol = checker.getSymbolAtLocation(type.expression);
      const target = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      const item = byName(symbols, target);
      if (item?.section) links.push(link(item, page));
    }
  }
  return [...new Set(links)];
}

function byName(symbols, target) {
  if (!target) return undefined;
  if (symbols.has(target)) return symbols.get(target);
  const file = posix(target.declarations?.[0]?.getSourceFile().fileName ?? '');
  const match = /packages\/([\w-]+)\/dist\/(.+)\.d\.ts$/.exec(file);
  if (!match) return undefined;
  return [...symbols.values()].find(
    (item) => item.name === target.name && item.package === match[1] && item.path === match[2],
  );
}

function renderClass(item, node, symbols) {
  const members = classMembers(node, symbols);
  const constructors = overloads(members.filter(ts.isConstructorDeclaration));
  const properties = members.filter(
    (member) => ts.isPropertyDeclaration(member) || ts.isGetAccessorDeclaration(member),
  );
  const exposed = constructors.flatMap((node) => node.parameters.filter((parameter) =>
    hasModifier(parameter, ts.SyntaxKind.ReadonlyKeyword) || hasModifier(parameter, ts.SyntaxKind.PublicKeyword),
  )).filter((parameter) => !isHidden(parameter));
  const lines = [
    ...constructors.map((member) => `constructor${parameters(member)};`),
    ...exposed.map((parameter) => `readonly ${parameter.name.getText()}: ${propertyType(parameter)};`),
    ...properties.map((member) =>
      ts.isGetAccessorDeclaration(member)
        ? `${prefix(member)}get ${member.name.getText()}(): ${returnType(member)};`
        : property(member, member.name.getText()),
    ),
  ];
  const body = lines.map((line) => `  ${line.replaceAll('\n', '\n  ')}`).join('\n');
  const abstract = hasModifier(node, ts.SyntaxKind.AbstractKeyword) ? 'abstract ' : '';
  const blocks = [code(`${abstract}class ${heading(node, item.name)}${body ? ` {\n${body}\n}` : ''}`)];
  const methods = Map.groupBy(members.filter(ts.isMethodDeclaration), (member) =>
    `${hasModifier(member, ts.SyntaxKind.StaticKeyword) ? 'static ' : ''}${member.name.getText()}`,
  );
  for (const nodes of methods.values()) {
    const name = nodes[0].name.getText();
    const id = anchor(item, name.replaceAll(/[^\w$]/g, ''));
    const signatures = overloads(nodes).map((member) => callable(member, name)).join('\n');
    blocks.push(`#### ${name.replaceAll(/[[\]]/g, '\\$&')} { #${id} }`, code(signatures));
  }
  return blocks;
}

function renderVariable(item, node) {
  const { initializer } = node;
  if (!node.type && initializer && ts.isAsExpression(initializer) && ts.isObjectLiteralExpression(initializer.expression)) {
    return code(`const ${item.name} = ${print(initializer)};`);
  }
  if (initializer && ts.isArrowFunction(initializer) && !node.type) {
    return code(`function ${item.name}${typeParameters(initializer)}${parameters(initializer)}: ${returnType(initializer)};`);
  }
  return code(`const ${item.name}: ${propertyType(node)};`);
}

function render(item, symbols) {
  const { page } = item.section;
  const [first] = item.declarations;
  const source = first.getSourceFile();
  const line = source.getLineAndCharacterOfPosition(first.getStart()).line + 1;
  const file = posix(relative(root, source.fileName));
  const blocks = [`### ${item.name} { #${anchor(item)} }`];
  const functions = item.declarations.filter(ts.isFunctionDeclaration);
  if (functions.length > 0) {
    blocks.push(code(overloads(functions).map((node) => `function ${callable(node, item.name)}`).join('\n')));
  }
  for (const node of item.declarations) {
    if (ts.isClassDeclaration(node)) blocks.push(...renderClass(item, node, symbols));
    else if (ts.isInterfaceDeclaration(node)) {
      blocks.push(code(print(node).replace(/^export /, '')));
    } else if (ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) {
      blocks.push(code(print(node).replace(/^export /, '')));
    } else if (ts.isVariableDeclaration(node)) blocks.push(renderVariable(item, node));
    else if (!ts.isFunctionDeclaration(node)) throw new Error(`${file}: cannot document ${item.name}`);
  }
  const parents = item.declarations.flatMap((node) => parentLinks(node, symbols, page));
  const notes = [`[Source](${repository}/${file}#L${line})`];
  if (item.specifier.split('/').length > 2) notes.unshift(`Import from \`${item.specifier}\``);
  if (parents.length > 0) notes.unshift(`See also ${[...new Set(parents)].join(', ')}`);
  blocks.splice(1, 0, `${notes.join(' · ')}`);
  return blocks.join('\n\n');
}

const rank = (item) => {
  const [node] = item.declarations;
  if (ts.isClassDeclaration(node)) return 0;
  if (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) return 1;
  return 2;
};

const directives = readDirectives();
const sections = directives.filter((section) => section.path !== 're-exports');
const summaries = directives.filter((section) => section.path === 're-exports');
const symbols = collectSymbols();
const missing = assign(symbols, sections);
missing.push(...[...reExports.keys()]
  .filter((name) => !summaries.some((section) => section.name === name))
  .map((name) => `the re-exports of ${name}`));
const empty = sections.filter((section) => section.symbols.length === 0);
if (missing.length > 0 || empty.length > 0) {
  for (const name of missing) console.error(`not in the API reference: ${name}`);
  for (const section of empty) {
    console.error(`${posix(relative(root, section.page))}: nothing is exported from ${section.name}/${section.path}`);
  }
  if (!process.argv.includes('--partial')) process.exit(1);
}

rmSync(output, { recursive: true, force: true });
for (const section of sections) {
  const target = join(output, `${join(section.name, section.path)}.md`);
  mkdirSync(dirname(target), { recursive: true });
  const ordered = section.symbols.map((item, index) => ({ item, index }));
  ordered.sort((left, right) => rank(left.item) - rank(right.item) || left.index - right.index);
  writeFileSync(target, `${ordered.map(({ item }) => render(item, symbols)).join('\n\n')}\n`);
}
for (const section of summaries) {
  mkdirSync(join(output, section.name), { recursive: true });
  writeFileSync(join(output, section.name, 're-exports.md'), `${renderReExports(section, symbols)}\n`);
}
console.log(`documented ${symbols.size - missing.length} exports in ${sections.length} sections`);
