import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from '../helpers/forge.js';

const dir = join(REPO, 'dashboard', 'src');
const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));

describe('dashboard source scan (11.3, 11.4, 1.6, 9.1)', () => {
  it('finds the sources', () => {
    expect(files.length).toBeGreaterThan(10);
  });
  const banned: Array<[string, RegExp]> = [
    ['innerHTML', /\binnerHTML\b/],
    ['outerHTML', /\bouterHTML\b/],
    ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
    ['document.write', /document\s*\.\s*write/],
    ['eval', /\beval\s*\(/],
    ['new Function', /new\s+Function\b/],
    ['DOMParser/createContextualFragment', /DOMParser|createContextualFragment/],
    ['setAttribute on* handler', /setAttribute\(\s*['"]on/i],
  ];
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const [name, re] of banned) it(`${f} does not use ${name}`, () => expect(src).not.toMatch(re));
    it(`${f} has no http(s) string literal`, () => expect(src).not.toMatch(/['"`]https?:\/\//));
  }
  it('adds no runtime dependency (dashboard/package.json absent, root has no dependencies)', () => {
    const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies ?? {}).toEqual({});
  });
});
