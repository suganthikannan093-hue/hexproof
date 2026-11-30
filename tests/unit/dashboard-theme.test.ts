import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, contrastPairs, cssVarName, effectFrequenciesHz, tokens } from '../../dashboard/src/theme.js';
import { CSP } from '../../src/serve/static.js';
import { REPO } from '../helpers/forge.js';

const css = readFileSync(join(REPO, 'dashboard', 'src', 'style.css'), 'utf8');

describe('theme (9.8, 10.1, 10.2, 9.4)', () => {
  it('every contrast pair meets its minimum (WCAG luminance)', () => {
    for (const p of contrastPairs) {
      const r = contrast(tokens[p.fg], tokens[p.bg]);
      expect(r, `${p.fg} on ${p.bg} (${p.use}) = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(p.min);
    }
  });
  it('known reference ratios', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });
  it('CSS custom properties mirror the tokens', () => {
    for (const [k, v] of Object.entries(tokens)) {
      const m = new RegExp(`${cssVarName(k)}:\\s*(#[0-9a-fA-F]{6});`).exec(css);
      expect(m?.[1]?.toLowerCase(), cssVarName(k)).toBe(v);
    }
  });
  it('no effect flashes faster than 3 times per second', () => {
    for (const hz of Object.values(effectFrequenciesHz)) expect(hz).toBeLessThanOrEqual(3);
  });
  it('keyframe animations are at least 0.33 s per cycle and never infinite except the possessed pulse', () => {
    const uses = [...css.matchAll(/animation:\s*([a-z-]+)\s+([\d.]+)s[^;]*;/g)];
    expect(uses.length).toBeGreaterThan(3);
    for (const u of uses) {
      const dur = Number(u[2]);
      expect(dur, u[0]).toBeGreaterThanOrEqual(0.33);
      if (u[0].includes('infinite')) expect(u[1]).toBe('pulse');
    }
  });
  it('has a no-fx rule, a reduced-motion rule, and a 3 px focus ring; never outline: none without replacement', () => {
    expect(css).toContain(':root.no-fx');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toMatch(/:focus-visible\s*\{\s*outline:\s*3px solid/);
    const nones = css.split('\n').filter((l) => /outline:\s*none/.test(l));
    expect(nones.every((l) => l.includes(':focus:not(:focus-visible)'))).toBe(true);
  });
  it('uses no external host, web font, or @import', () => {
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).not.toContain('@import');
    expect(css).not.toContain('@font-face');
  });
  it('the page CSP meta tag equals the server header', () => {
    const html = readFileSync(join(REPO, 'dashboard', 'index.html'), 'utf8');
    expect(html).toContain(`content="${CSP}"`);
    expect(html).not.toMatch(/https?:\/\//);
  });
});
