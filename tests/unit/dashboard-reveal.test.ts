import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codePointLabel, countByFamily, excerpt, familyOf, revealSegments } from '../../dashboard/src/reveal.js';
import { foldText } from '../../src/normalize/helpers.js';
import { REPO } from '../helpers/forge.js';

describe('reveal (4.x)', () => {
  it('labels the documented examples', () => {
    expect(codePointLabel(0x202e)).toBe('U+202E RLO');
    expect(codePointLabel(0x200b)).toBe('U+200B ZWSP');
    expect(codePointLabel(0xe0041)).toBe('U+E0041 TAG A');
    expect(codePointLabel(0xe007f)).toBe('U+E007F CANCEL TAG');
    expect(codePointLabel(0x07)).toBe('U+0007 BEL');
    expect(codePointLabel(0xd800)).toBe('U+D800 LONE SURROGATE');
  });
  it('splits text and hidden code points; tab and newline stay text', () => {
    const segs = revealSegments('a\u202eb\t\n\u200bc\u{E0041}');
    expect(segs.filter((s) => s.kind === 'hidden').map((s) => (s.kind === 'hidden' ? s.family : ''))).toEqual(['bidi', 'zero-width', 'tag']);
    expect(countByFamily(segs)).toEqual({ bidi: 1, tag: 1, 'zero-width': 1, control: 0 });
  });
  it('handles lone surrogates and non-strings without throwing', () => {
    expect(() => revealSegments('a\ud800b')).not.toThrow();
    expect(revealSegments(undefined)).toEqual([]);
    expect(revealSegments(42)).toEqual([]);
    expect(familyOf(0x41)).toBeNull();
  });
  it('excerpt caps at 20 lines or 2000 characters', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n');
    const e = excerpt(lines);
    expect(e.truncated).toBe(true);
    expect(e.text.split('\n')).toHaveLength(20);
    expect(excerpt('x'.repeat(2500)).text).toHaveLength(2000);
    expect(excerpt('short').truncated).toBe(false);
  });
  it('the hidden set is a superset of the normaliser hidden set (parity)', () => {
    const src = readFileSync(join(REPO, 'src', 'normalize', 'helpers.ts'), 'utf8');
    expect(src).toContain('HIDDEN_RE');
    const missing: string[] = [];
    for (let cp = 0; cp <= 0xe007f; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      const ch = String.fromCodePoint(cp);
      if (foldText(ch).startsWith('\\u{') && familyOf(cp) === null) missing.push(cp.toString(16));
    }
    expect(missing).toEqual([]);
  });
});
