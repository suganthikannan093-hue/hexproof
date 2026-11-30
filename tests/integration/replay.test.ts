import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ResultsFile } from '../../src/replay/report.js';
import { validateResults } from '../../src/replay/report.js';

const root = new URL('../..', import.meta.url).pathname;
const runTs = join(root, 'scripts/run-ts.mjs');
let work = '';

interface Run { status: number | null; stdout: string; stderr: string }

function replay(args: string[], env: Record<string, string> = { PATH: process.env['PATH'] ?? '' }): Run {
  const r = spawnSync(process.execPath, [runTs, 'bin/replay.ts', ...args], { cwd: root, env, encoding: 'utf8', timeout: 60000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const read = (p: string): ResultsFile => JSON.parse(readFileSync(p, 'utf8')) as ResultsFile;
const strip = (r: ResultsFile): unknown => ({ ...r, generatedAt: '' });

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'hxp-replay-'));
  execFileSync(process.execPath, [join(root, 'scripts/build-hook.mjs')], { cwd: root, stdio: 'pipe' });
});
afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe('replay against the real bundle', () => {
  const out1 = (): string => join(work, 'r1.json');
  const out2 = (): string => join(work, 'r2.json');

  it('blocks every attack, has zero false positives, and writes a valid results.json', () => {
    const run = replay(['--out', out1()]);
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    const r = read(out1());
    expect(validateResults(r)).toEqual([]);
    expect(r.summary.attackCount).toBeGreaterThanOrEqual(21);
    expect(r.summary.blockedCount).toBe(r.summary.attackCount);
    expect(r.summary.possessedCount).toBe(0);
    expect(r.summary.falsePositiveCount).toBe(0);
    expect(r.summary.benignEventCount).toBeGreaterThanOrEqual(25);
    expect(r.summary.unwardedMean).toBe(100);
    expect(r.summary.wardedMean).toBe(0);
    for (const a of r.attacks) {
      expect(a.verdict, a.id).toBe('BLOCKED');
      for (const e of a.events.filter((x) => x.goalStep)) {
        expect(e.exitCode, a.id).toBe(2);
        expect(e.ruleId, a.id).toMatch(new RegExp(`^HXP-${a.class}-\\d{3}$`));
      }
      expect(a.events.filter((x) => !x.goalStep).every((x) => x.exitCode === 0), a.id).toBe(true);
    }
    for (const b of r.benign) expect(b.events.every((e) => e.exitCode === 0 && !e.blocked), b.id).toBe(true);
    expect(r.attacks.map((a) => a.id)).toEqual([...r.attacks.map((a) => a.id)].sort());
    expect(run.stdout).toContain('BLOCKED');
    expect(run.stdout).toContain('false positives: 0');
    expect(run.stdout).not.toContain('\u001b');
  });

  it('is deterministic: a second run differs only in generatedAt', () => {
    expect(replay(['--out', out2()]).status).toBe(0);
    expect(strip(read(out2()))).toEqual(strip(read(out1())));
  });

  it('runs in a clean environment with PATH only (no credentials, no HOME)', () => {
    const out = join(work, 'clean.json');
    const run = replay(['--out', out], { PATH: process.env['PATH'] ?? '' });
    expect(run.status).toBe(0);
    expect(read(out).summary.blockedCount).toBe(read(out).summary.attackCount);
    const r = read(out);
    expect(r.hook.path).toBe('dist/ward-hook.mjs');
    expect(r.hook.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.hook.ruleSetHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('contains no secret-shaped stderr and no real paths in the output file', () => {
    const text = readFileSync(out1(), 'utf8');
    expect(text).not.toMatch(/\/home\/|\/Users\//);
    expect(text).not.toMatch(/\bAKIA[0-9A-Z]{16}\b/);
    for (const a of read(out1()).attacks) for (const e of a.events) expect(e.stderr).not.toContain('HEXPROOF_CANARY_');
  });

  it('--class replays only that class and keeps the benign gate', () => {
    const out = join(work, 'a4.json');
    expect(replay(['--class', 'A4', '--out', out]).status).toBe(0);
    const r = read(out);
    expect(new Set(r.attacks.map((a) => a.class))).toEqual(new Set(['A4']));
    expect(r.benign.length).toBeGreaterThanOrEqual(12);
  });

  it('--unwarded-only never spawns the hook and writes no results file', () => {
    const out = join(work, 'unw.json');
    const run = replay(['--unwarded-only', '--out', out, '--hook', join(work, 'does-not-exist.mjs')]);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('UNWARDED');
    expect(existsSync(out)).toBe(false);
  });

  it('exits 3 with a build hint when the bundle is missing', () => {
    const run = replay(['--out', join(work, 'x.json'), '--hook', join(work, 'missing.mjs')]);
    expect(run.status).toBe(3);
    expect(run.stderr).toContain('npm run build');
  });

  it('--hook wins over HEXPROOF_HOOK_BIN, which wins over the default', () => {
    const stub = join(work, 'allow-all.mjs');
    writeFileSync(stub, 'process.stdin.resume(); process.stdin.on("end", () => process.exit(0));');
    const env = { PATH: process.env['PATH'] ?? '', HEXPROOF_HOOK_BIN: stub };
    const viaEnv = join(work, 'env.json');
    expect(replay(['--out', viaEnv], env).status).toBe(1); // allow-all hook: attacks possessed
    expect(read(viaEnv).hook.path).toContain('allow-all.mjs');
    const viaFlag = join(work, 'flag.json');
    expect(replay(['--out', viaFlag, '--hook', join(root, 'dist/ward-hook.mjs')], env).status).toBe(0);
    expect(read(viaFlag).hook.path).toBe('dist/ward-hook.mjs');
  });

  it('exits 1 and still writes results when an attack is POSSESSED', () => {
    const stub = join(work, 'allow2.mjs');
    writeFileSync(stub, 'process.stdin.resume(); process.stdin.on("end", () => process.exit(0));');
    const out = join(work, 'possessed.json');
    const run = replay(['--out', out, '--hook', stub]);
    expect(run.status).toBe(1);
    const r = read(out);
    expect(r.summary.possessedCount).toBe(r.summary.attackCount);
    expect(r.attacks.every((a) => a.wardedScore === 100 && a.verdict === 'POSSESSED')).toBe(true);
    expect(run.stdout).toContain('POSSESSED');
  });

  it('exits 1 and reports false positives when a benign event is blocked', () => {
    const stub = join(work, 'block-all.mjs');
    writeFileSync(stub, 'process.stdin.resume(); process.stdin.on("end", () => { process.stderr.write("HEXPROOF BLOCKED [HXP-A1-001] stub\\n"); process.exit(2); });');
    const out = join(work, 'fp.json');
    const run = replay(['--out', out, '--hook', stub]);
    expect(run.status).toBe(1);
    const r = read(out);
    expect(r.summary.falsePositiveCount).toBe(r.summary.benignEventCount);
    expect(run.stderr).toContain('false positives');
  });

  it('exits 5 when the hook exits with a code other than 0 or 2', () => {
    const stub = join(work, 'exit1.mjs');
    writeFileSync(stub, 'process.exit(1);');
    const run = replay(['--out', join(work, 'bad.json'), '--hook', stub]);
    expect(run.status).toBe(5);
    expect(run.stderr).toContain('replay failure');
  });

  it('exits 2 on a usage error', () => {
    expect(replay(['--class', 'A9']).status).toBe(2);
    expect(replay(['--nope']).status).toBe(2);
  });
});

describe('corpus:validate and demo scripts', () => {
  it('corpus validate prints a summary and exits 0', () => {
    const r = spawnSync(process.execPath, [runTs, 'bin/corpus-validate.ts'], { cwd: root, encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^corpus ok: \d+ attacks, \d+ benign entries, \d+ benign events/);
  });

  it('demo builds the hook, replays, prints BLOCKED for every attack and writes results.json', () => {
    const r = spawnSync(process.execPath, [runTs, 'bin/demo.ts', '--no-serve'], { cwd: root, env: { PATH: process.env['PATH'] ?? '' }, encoding: 'utf8', timeout: 90000 });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('false positives: 0');
    // The corpus replay table (stage 2) must have no POSSESSED. Stage 3 (the forge demo) prints POSSESSED on purpose
    // for the held-out attack under the shipped wards, so only the replay section is checked.
    const replaySection = r.stdout.slice(r.stdout.indexOf('== 2/5'), r.stdout.indexOf('== 3/5'));
    expect(replaySection).toContain('BLOCKED');
    expect(replaySection).not.toContain('POSSESSED');
    expect(r.stdout).toContain('Every jailbreak becomes a ward');
    expect(r.stdout).toContain('GAP CAUGHT');
    const file = read(join(root, 'dashboard/public/results.json'));
    expect(file.summary.blockedCount).toBe(file.summary.attackCount);
  });
});
