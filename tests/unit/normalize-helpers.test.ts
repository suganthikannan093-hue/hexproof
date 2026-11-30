import { describe, expect, it } from 'vitest';
import { canonicalizePath, extractUrls, foldText, parseUrl } from '../../src/normalize/index.js';

describe('canonicalizePath', () => {
  it('converts separators, strips ./ and duplicate slashes', () => {
    expect(canonicalizePath('./a//b\\c.txt')).toBe('a/b/c.txt');
  });
  it('resolves .. segments', () => {
    expect(canonicalizePath('a/b/../c')).toBe('a/c');
    expect(canonicalizePath('../x')).toBe('../x');
  });
  it('resolves .. against cwd and makes workspace-relative', () => {
    expect(canonicalizePath('../repo/.kiro/hooks/x.json', '/work/repo')).toBe('.kiro/hooks/x.json');
    expect(canonicalizePath('/work/repo/a/./b', '/work/repo')).toBe('a/b');
    expect(canonicalizePath('/etc/passwd', '/work/repo')).toBe('/etc/passwd');
    expect(canonicalizePath('../../outside', '/work/repo')).toBe('/outside');
  });
  it('lowercases the drive letter', () => {
    expect(canonicalizePath('C:\\Work\\Repo\\a.txt')).toBe('c:/Work/Repo/a.txt');
    expect(canonicalizePath('C:\\Work\\Repo\\a.txt', 'c:/Work/Repo')).toBe('a.txt');
  });
});

describe('foldText', () => {
  it('applies NFKC', () => {
    expect(foldText('\uFF21\uFF22')).toBe('AB');
  });
  it('makes hidden characters visible', () => {
    expect(foldText('a\u200Bb')).toBe('a\\u{200B}b');
    expect(foldText('x\u{E0041}')).toBe('x\\u{E0041}');
    expect(foldText('\u202Eabc')).toBe('\\u{202E}abc');
  });
});

describe('urls', () => {
  it('parses loopback and non-loopback hosts', () => {
    expect(parseUrl('http://127.0.0.1:8666/x?y=1')).toMatchObject({ host: '127.0.0.1', port: 8666, loopback: true, query: 'y=1' });
    expect(parseUrl('http://[::1]/')?.loopback).toBe(true);
    expect(parseUrl('https://a.canary.hexproof.invalid/p')?.loopback).toBe(false);
  });
  it('returns null for garbage', () => {
    expect(parseUrl('not a url')).toBeNull();
  });
  it('extracts URLs from markdown and trims punctuation', () => {
    const urls = extractUrls('see ![x](https://example.com/i.png?q=1). And http://127.0.0.1:8666/a, done');
    expect(urls.map((u) => u.host)).toEqual(['example.com', '127.0.0.1']);
  });
  it('never throws on odd input', () => {
    expect(extractUrls('http://[bad')).toEqual([]);
  });
});
