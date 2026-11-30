import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const sha = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
const made: string[] = [];

afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('candidate bundle build (forge 5.5, 10.4, 10.5)', () => {
  it('writes only to --out and leaves dist/ward-hook.mjs untouched', () => {
    const dist = join(root, 'dist', 'ward-hook.mjs');
    const before = existsSync(dist) ? sha(dist) : null;
    const dir = mkdtempSync(join(tmpdir(), 'hexproof-forge-build-'));
    made.push(dir);
    cpSync(join(root, 'wards', 'rules'), join(dir, 'rules'), { recursive: true });
    const out = join(dir, 'candidate', 'ward-hook.mjs');
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'build-hook.mjs'), '--rules', join(dir, 'rules'), '--out', out], { cwd: tmpdir(), encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(out)).toBe(true);
    expect(readdirSync(join(dir, 'candidate'))).toEqual(['ward-hook.mjs']);
    expect(readdirSync(dir).sort()).toEqual(['candidate', 'rules']);
    expect(existsSync(dist) ? sha(dist) : null).toBe(before);
  });

  it('a candidate built from the shipped rules is byte-identical to the default build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hexproof-forge-build-'));
    made.push(dir);
    const out = join(dir, 'ward-hook.mjs');
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'build-hook.mjs'), '--rules', join(root, 'wards', 'rules'), '--out', out], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const def = join(dir, 'default.mjs');
    const d = spawnSync(process.execPath, [join(root, 'scripts', 'build-hook.mjs'), '--out', def], { cwd: root, encoding: 'utf8' });
    expect(d.status, d.stderr).toBe(0);
    expect(sha(out)).toBe(sha(def));
  });

  it('rejects a missing value and an unknown argument', () => {
    const a = spawnSync(process.execPath, [join(root, 'scripts', 'build-hook.mjs'), '--out'], { encoding: 'utf8' });
    expect(a.status).toBe(1);
    const b = spawnSync(process.execPath, [join(root, 'scripts', 'build-hook.mjs'), '--bogus'], { encoding: 'utf8' });
    expect(b.status).toBe(1);
  });
});
