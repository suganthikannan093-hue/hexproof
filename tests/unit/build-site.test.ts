import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertStandaloneSite, REQUIRED_SITE_FILES, writeNoJekyll } from '../../scripts/build-site.js';

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fakeSite(opts?: { skip?: string; extraUrl?: string; base?: string }): string {
  const dir = mkdtempSync(join(tmpdir(), 'hexproof-site-'));
  temps.push(dir);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const base = opts?.base ?? '/hexproof/';
  const skip = opts?.skip;
  if (skip !== 'index.html') {
    writeFileSync(
      join(dir, 'index.html'),
      `<!doctype html><html><head><link rel="stylesheet" href="${base}assets/index.css"></head><body><script type="module" src="${base}assets/index.js"></script></body></html>\n`,
    );
  }
  writeFileSync(join(dir, 'assets', 'index.js'), `fetch("./results.json");\n${opts?.extraUrl ?? ''}`);
  writeFileSync(join(dir, 'assets', 'index.css'), 'body{margin:0}');
  for (const name of ['results.json', 'forge-demo.json', 'planted-gap.json']) {
    if (skip === name) continue;
    writeFileSync(join(dir, name), '{"ok":true}');
  }
  if (skip !== '.nojekyll') writeNoJekyll(dir);
  return dir;
}

describe('assertStandaloneSite', () => {
  it('accepts a complete Pages build', () => {
    expect(() => assertStandaloneSite(fakeSite())).not.toThrow();
  });

  it('lists every required file', () => {
    expect(REQUIRED_SITE_FILES).toEqual([
      'index.html',
      'results.json',
      'forge-demo.json',
      'planted-gap.json',
      '.nojekyll',
    ]);
  });

  it('rejects a missing baked-in results file', () => {
    expect(() => assertStandaloneSite(fakeSite({ skip: 'results.json' }))).toThrow(
      /missing: results\.json/,
    );
  });

  it('rejects an index that does not use the Pages base', () => {
    expect(() => assertStandaloneSite(fakeSite({ base: './' }))).toThrow(/Vite base/);
  });

  it('rejects unexpected absolute URLs in JS/CSS/HTML, not in results.json', () => {
    expect(() =>
      assertStandaloneSite(fakeSite({ extraUrl: 'https://cdn.example/tracker.js' })),
    ).toThrow(/unexpected absolute URLs/);
    const dir = fakeSite();
    writeFileSync(
      join(dir, 'results.json'),
      JSON.stringify({ publicSource: 'https://docs.aws.amazon.com/example' }),
    );
    expect(() => assertStandaloneSite(dir)).not.toThrow();
  });

  it('allows a JSON Schema $schema identifier in JS', () => {
    expect(() =>
      assertStandaloneSite(fakeSite({ extraUrl: 'https://json-schema.org/draft/2020-12/schema' })),
    ).not.toThrow();
  });
});
