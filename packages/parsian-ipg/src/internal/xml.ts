import { InvalidArgumentError } from '@archinest/core';

export interface XmlElement {
  name: string;
  attributes: Readonly<Record<string, string>>;
  children: XmlElement[];
  text: string;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ILLEGAL = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u;
const NAME = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;
const MAX_DEPTH = 64;

export class XmlError extends Error {
  constructor(reason: string) {
    super(`Invalid XML: ${reason}`);
    this.name = 'XmlError';
  }
}

export function escapeXml(value: string): string {
  if (ILLEGAL.test(value)) throw new InvalidArgumentError({ argumentName: 'text' });
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
    .replaceAll('\r', '&#13;');
}

function decode(text: string): string {
  return text.replace(/&([^;&]*)(;?)/g, (_match, entity: string, end: string) => {
    if (end === '') throw new XmlError('unterminated entity');
    const code = /^#x([0-9a-fA-F]+)$/.exec(entity)?.[1];
    const decimal = /^#(\d+)$/.exec(entity)?.[1];
    if (code !== undefined || decimal !== undefined) {
      const point = code === undefined ? Number(decimal) : Number.parseInt(code, 16);
      if (point > 0x10ffff || ILLEGAL.test(String.fromCodePoint(point))) throw new XmlError('illegal character reference');
      return String.fromCodePoint(point);
    }
    const named = Object.hasOwn(NAMED_ENTITIES, entity) ? NAMED_ENTITIES[entity] : undefined;
    if (named === undefined) throw new XmlError('unknown entity');
    return named;
  });
}

function localName(name: string): string {
  return name.slice(name.indexOf(':') + 1);
}

function parseTag(body: string): XmlElement {
  const name = /^[^\s/]+/.exec(body)?.[0] ?? '';
  if (!NAME.test(name)) throw new XmlError('bad element name');
  const attributes: Record<string, string> = {};
  const pattern = /\s+([^\s=/]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  pattern.lastIndex = name.length;
  let consumed = name.length;
  for (let match = pattern.exec(body); match !== null; match = pattern.exec(body)) {
    attributes[match[1] as string] = decode(match[2] ?? match[3] ?? '');
    consumed = pattern.lastIndex;
  }
  if (body.slice(consumed).trim() !== '') throw new XmlError('bad attribute');
  return { name: localName(name), attributes, children: [], text: '' };
}

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<((?:"[^"]*"|'[^']*'|[^'"<>])+)>|([^<]+)|(<)/g;

export function parseXml(source: string): XmlElement {
  const root: XmlElement = { name: '', attributes: {}, children: [], text: '' };
  const open: { element: XmlElement; tag: string }[] = [{ element: root, tag: '' }];
  for (const match of source.replace(/^\uFEFF/, '').matchAll(TOKEN)) {
    const [token, cdata, closing, tag, text, stray] = match;
    const current = open[open.length - 1] as { element: XmlElement; tag: string };
    if (stray !== undefined) throw new XmlError('markup that is not allowed');
    if (cdata !== undefined) current.element.text += cdata;
    else if (text !== undefined) {
      if (open.length === 1 && text.trim() !== '') throw new XmlError('text outside the document element');
      current.element.text += decode(text);
    } else if (closing !== undefined) {
      if (open.length === 1 || closing !== current.tag) throw new XmlError('mismatched end tag');
      open.pop();
    } else if (tag !== undefined) {
      if (tag.startsWith('!')) throw new XmlError('declarations are not allowed');
      const selfClosing = tag.endsWith('/');
      const element = parseTag(selfClosing ? tag.slice(0, -1) : tag);
      current.element.children.push(element);
      if (!selfClosing) open.push({ element, tag: /^[^\s/]+/.exec(tag)?.[0] ?? '' });
      if (open.length > MAX_DEPTH) throw new XmlError('nesting is too deep');
    } else if (!token.startsWith('<!--') && !token.startsWith('<?')) {
      throw new XmlError('unexpected token');
    }
  }
  if (open.length !== 1 || root.children.length !== 1) throw new XmlError('the document is incomplete');
  return root.children[0] as XmlElement;
}

export function childOf(element: XmlElement, name: string): XmlElement | undefined {
  return element.children.find((child) => child.name === name);
}

export function descendantsOf(element: XmlElement, name: string): XmlElement[] {
  return element.children.flatMap((child) => [...(child.name === name ? [child] : []), ...descendantsOf(child, name)]);
}
