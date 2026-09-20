import { describe, expect, it } from 'vitest';

import {
  ConfigParseError,
  formatConfigValue,
  parseMjolnirConfig,
  splitList,
} from '../src/parse.js';

describe('parseMjolnirConfig', () => {
  it('parses KEY=VALUE lines, ignoring blanks and comments', () => {
    const text = `
# comment
APP_NAME=Mjolnir

  APP_ENV = development   # trailing comment
export DB_SSL=false
`;
    expect(parseMjolnirConfig(text)).toEqual({
      APP_NAME: 'Mjolnir',
      APP_ENV: 'development',
      DB_SSL: 'false',
    });
  });

  it('keeps quoted values literally, including # and spaces', () => {
    const text = [
      `A="hello world # not a comment"`,
      `B='single $quoted \\ value'`,
      `C="x" # comment after quote`,
      `D=''`,
      `E=""`,
    ].join('\n');
    expect(parseMjolnirConfig(text)).toEqual({
      A: 'hello world # not a comment',
      B: 'single $quoted \\ value',
      C: 'x',
      D: '',
      E: '',
    });
  });

  it('does not interpolate variables', () => {
    expect(parseMjolnirConfig('A=$HOME/x\nB="${A}"')).toEqual({ A: '$HOME/x', B: '${A}' });
  });

  it('accepts CRLF line endings and a BOM', () => {
    expect(parseMjolnirConfig('﻿A=1\r\nB=2\r\n')).toEqual({ A: '1', B: '2' });
  });

  it('treats an empty value and a missing value the same way', () => {
    expect(parseMjolnirConfig('A=\nB= \n')).toEqual({ A: '', B: '' });
  });

  it('keeps = inside values', () => {
    expect(parseMjolnirConfig('A=a=b=c')).toEqual({ A: 'a=b=c' });
  });

  it('only strips a trailing comment preceded by whitespace', () => {
    expect(parseMjolnirConfig('A=http://x/#frag\nB=x #c')).toEqual({ A: 'http://x/#frag', B: 'x' });
  });

  it('lets the last occurrence of a key win', () => {
    expect(parseMjolnirConfig('A=1\nA=2')).toEqual({ A: '2' });
  });

  it('reports the line of malformed input', () => {
    expect(() => parseMjolnirConfig('A=1\nnot a line')).toThrow(
      new ConfigParseError(2, 'expected KEY=VALUE, got "not a line"'),
    );
    expect(() => parseMjolnirConfig('1A=x')).toThrow(/line 1: invalid key "1A"/);
    expect(() => parseMjolnirConfig('A="open')).toThrow(/line 1: unterminated " quote/);
    expect(() => parseMjolnirConfig(`A='x' y`)).toThrow(/unexpected text after closing quote/);
  });
});

describe('formatConfigValue', () => {
  it('writes safe values bare and round-trips everything else', () => {
    const samples = [
      '',
      'Mjolnir',
      'postgres://u:p@h:5432/db',
      'hello world',
      'a # b',
      "it's",
      '$HOME and `cmd` and \\',
      'ñandú',
    ];
    for (const sample of samples) {
      const line = `K=${formatConfigValue(sample)}`;
      expect(parseMjolnirConfig(line), line).toEqual({ K: sample });
    }
    expect(formatConfigValue('Mjolnir')).toBe('Mjolnir');
    expect(formatConfigValue('hello world')).toBe(`'hello world'`);
  });

  it('refuses values that need escaping', () => {
    expect(() => formatConfigValue(`it's "quoted"`)).toThrow(/cannot be represented/);
    expect(() => formatConfigValue(`it's $x`)).toThrow(/cannot be represented/);
  });
});

describe('splitList', () => {
  it('splits on commas, trims and drops empties', () => {
    expect(splitList(' a, b ,,c ')).toEqual(['a', 'b', 'c']);
    expect(splitList('')).toEqual([]);
  });
});
