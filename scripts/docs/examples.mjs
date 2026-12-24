import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const workspace = join(root, '.docs-examples');
const docs = join(root, 'docs');
const generatedClient = join(workspace, 'generated/prisma/client.ts');

function* markdownFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(path);
    else if (entry.name.endsWith('.md')) yield path;
  }
}

function readFences(page) {
  const fences = [];
  let open;
  let above = '';
  readFileSync(page, 'utf8').split('\n').forEach((text, index) => {
    if (open) {
      if (text.trim() === open.marker) {
        fences.push({ ...open, code: open.lines.join('\n') });
        open = undefined;
      } else open.lines.push(text.startsWith(open.indent) ? text.slice(open.indent.length) : text.trimStart());
      return;
    }
    const match = /^(\s*)(`{3,})\s*([\w-]*)(.*)$/.exec(text);
    if (!match) {
      if (text.trim() !== '') above = text.trim();
      return;
    }
    const [, indent, marker, language, attributes] = match;
    const title = /title="([^"]+)"/.exec(attributes)?.[1] ?? (above === 'Output:' ? 'Output' : undefined);
    above = '';
    open = { page, indent, marker, language, title, line: index + 2, lines: [] };
  });
  if (open) throw new Error(`${relative(root, page)}:${open.line - 1}: the code block is never closed`);
  return fences;
}

const isTypeOnly = (node) => ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);

function declaredNames(source) {
  const names = new Map();
  for (const node of source.statements) {
    if (ts.isVariableStatement(node)) {
      for (const item of node.declarationList.declarations) {
        if (ts.isIdentifier(item.name)) names.set(item.name.text, { node, isType: false });
        else for (const element of item.name.elements) {
          if (element.name && ts.isIdentifier(element.name)) names.set(element.name.text, { node, isType: false });
        }
      }
    } else if (node.name && ts.isIdentifier(node.name)) names.set(node.name.text, { node, isType: isTypeOnly(node) });
  }
  return names;
}

function importedNames(source) {
  const names = new Set();
  for (const node of source.statements) {
    const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
    if (clause?.name) names.add(clause.name.text);
    if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) names.add(clause.namedBindings.name.text);
    else for (const item of clause?.namedBindings?.elements ?? []) names.add(item.name.text);
  }
  return names;
}

function usedNames(source) {
  const names = new Set();
  const visit = (node) => {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

function prepare(fence, earlier) {
  const source = ts.createSourceFile(fence.file, fence.code, ts.ScriptTarget.Latest, true);
  const declared = declaredNames(source);
  const known = new Set([...declared.keys(), ...importedNames(source)]);
  const imports = [];
  for (const name of usedNames(source)) {
    if (known.has(name)) continue;
    const origin = earlier.findLast((item) => item.declared.has(name));
    if (!origin) continue;
    const path = relative(dirname(fence.file), origin.file).replace(/\.ts$/, '.js');
    const { isType } = origin.declared.get(name);
    imports.push(`import { ${isType ? 'type ' : ''}${name} } from '${path.startsWith('.') ? path : `./${path}`}';`);
  }
  const exported = [...new Set([...declared.values()].map(({ node }) => node))]
    .filter((node) => !node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))
    .map((node) => (ts.canHaveDecorators(node) && ts.getDecorators(node)?.length ? node.modifiers.find((modifier) => !ts.isDecorator(modifier))?.getStart() ?? decoratedStart(node) : node.getStart()))
    .sort((left, right) => right - left);
  let { code } = fence;
  for (const position of exported) code = `${code.slice(0, position)}export ${code.slice(position)}`;
  return { ...fence, declared, text: `${imports.join(' ')}${code}\nexport {};\n` };
}

function decoratedStart(node) {
  const end = ts.getDecorators(node).at(-1).end;
  return end + node.getSourceFile().text.slice(end).search(/\S/);
}

export const pageName = (page) => relative(page.startsWith(docs) ? docs : root, page).replace(/\.md$/, '');

function* sourcePages() {
  yield* markdownFiles(docs);
  for (const name of readdirSync(join(root, 'packages'))) {
    const page = join(root, 'packages', name, 'README.md');
    if (!readFileSync(page, 'utf8').startsWith('<!-- Generated from')) yield page;
  }
}

export function readExamples(filter = '') {
  const examples = [];
  for (const page of sourcePages()) {
    const name = pageName(page);
    if (!name.includes(filter)) continue;
    const fences = readFences(page);
    const earlier = [];
    fences.forEach((fence, index) => {
      if (fence.language !== 'ts') return;
      if (fence.title && !/^[\w@./-]+\.ts$/.test(fence.title)) {
        throw new Error(`${relative(root, page)}:${fence.line}: the title of a ts block must be a file path`);
      }
      const file = join(workspace, name, fence.title ?? `block-${index + 1}.ts`);
      if (earlier.some((item) => item.file === file)) {
        throw new Error(`${relative(root, page)}:${fence.line}: ${fence.title} appears twice on this page`);
      }
      const next = fences[index + 1];
      const expected = next?.language === 'text' && next.title === 'Output' ? next.code : undefined;
      const example = prepare({ ...fence, file, expected }, earlier);
      earlier.push(example);
      examples.push(example);
    });
  }
  return examples;
}

export function compile(examples, outDir) {
  const files = new Map(examples.map((example) => [example.file, example]));
  const base = ts.readConfigFile(join(root, 'tsconfig.base.json'), ts.sys.readFile).config.compilerOptions;
  const { options } = ts.convertCompilerOptionsFromJson(
    { ...base, isolatedModules: false, declaration: false, declarationMap: false, sourceMap: false, rootDir: workspace, outDir },
    root,
  );
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, directoryExists } = host;
  const folders = new Set();
  for (const file of files.keys()) for (let path = dirname(file); path.length >= workspace.length; path = dirname(path)) folders.add(path);
  host.fileExists = (file) => files.has(file) || fileExists(file);
  host.readFile = (file) => files.get(file)?.text ?? readFile(file);
  host.directoryExists = (path) => folders.has(path) || directoryExists(path);
  host.getSourceFile = (file, target) => {
    const text = host.readFile(file);
    return text === undefined ? undefined : ts.createSourceFile(file, text, target);
  };
  host.resolveModuleNameLiterals = (literals, containing, redirect, settings, source) =>
    literals.map((literal) => {
      if (files.has(containing) && /\/generated\/prisma\/client\.js$/.test(literal.text)) {
        return { resolvedModule: { resolvedFileName: generatedClient, extension: '.ts', isExternalLibraryImport: false } };
      }
      const mode = ts.getModeForUsageLocation(source, literal, settings);
      return ts.resolveModuleName(literal.text, containing, settings, host, undefined, redirect, mode);
    });
  const program = ts.createProgram([...files.keys()], options, host);
  const problems = ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n  ');
    const example = files.get(diagnostic.file?.fileName);
    if (!example) return `${diagnostic.file ? relative(root, diagnostic.file.fileName) : 'examples'}: ${message}`;
    const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    return `${relative(root, example.page)}:${example.line + line}: ${message}`;
  });
  if (problems.length === 0) program.emit();
  return problems;
}
