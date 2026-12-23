import { InvalidArgumentError } from '@archinest/core';
import { describe, expect, it } from 'vitest';
import { childOf, escapeXml, parseXml, XmlError } from './xml.js';

describe('XML', () => {
  it('reads elements, attributes, entities and CDATA without prefixes', () => {
    const root = parseXml('<?xml version="1.0"?><!-- c --><s:a x="1 &amp; 2"><s:b>&lt;&#65;&#x42;<![CDATA[<&>]]></s:b><c/></s:a>');

    expect(root.name).toBe('a');
    expect(root.attributes['x']).toBe('1 & 2');
    expect(childOf(root, 'b')?.text).toBe('<AB<&>');
    expect(childOf(root, 'c')?.children).toEqual([]);
  });

  it.each([
    '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>',
    '<!DOCTYPE a SYSTEM "file:///etc/hostname"><a/>',
    '<a>&unknown;</a>',
    '<a>&constructor;</a>',
    '<a>& b</a>',
    '<a>&#0;</a>',
    '<a><b></a></b>',
    '<a/><a/>',
    '<a>',
    'text',
    '<a x=1/>',
  ])('refuses %s', (source) => {
    expect(() => parseXml(source)).toThrow(XmlError);
  });

  it('refuses deep nesting', () => {
    expect(() => parseXml(`${'<a>'.repeat(100)}${'</a>'.repeat(100)}`)).toThrow(XmlError);
  });

  it('escapes values and refuses characters XML cannot carry', () => {
    expect(escapeXml(`<a b="c">'&\r`)).toBe('&lt;a b=&quot;c&quot;&gt;&apos;&amp;&#13;');
    expect(() => escapeXml(`a${String.fromCharCode(1)}b`)).toThrow(InvalidArgumentError);
    expect(() => escapeXml('\ud800')).toThrow(InvalidArgumentError);
  });
});
