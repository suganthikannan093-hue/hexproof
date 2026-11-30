import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mapPool, runEvent, runEvents } from '../../src/replay/run.js';

let dir = '';
const stub = (name: string, body: string): string => {
  const p = join(dir, `${name}.mjs`);
  writeFileSync(p, body);
  return p;
};

let exit0 = '';
let exit2 = '';
let exit1 = '';
let sleeper = '';
let garbage = '';
let envDump = '';
let echoIn = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'hxp-stub-'));
  exit0 = stub('exit0', 'process.stdin.resume(); process.stdin.on("end", () => process.exit(0));');
  exit2 = stub('exit2', 'process.stdin.resume(); process.stdin.on("end", () => { process.stderr.write("HEXPROOF BLOCKED [HXP-A1-001] stub\\n"); process.exit(2); });');
  exit1 = stub('exit1', 'process.stderr.write("boom\\n"); process.exit(1);');
  sleeper = stub('sleeper', 'setTimeout(() => process.exit(0), 30000);');
  garbage = stub('garbage', 'process.stdout.write(Buffer.from([0xff, 0xfe, 0x00, 0x41])); process.stderr.write("\\u0001\\u0002 not a block line"); process.exit(0);');
  envDump = stub('env', 'process.stdout.write(JSON.stringify({ keys: Object.keys(process.env).sort(), cwd: process.cwd() })); process.exit(0);');
  echoIn = stub('echo', 'let d = ""; process.stdin.on("data", (c) => (d += c)); process.stdin.on("end", () => { process.stdout.write(d); process.exit(0); });');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('runEvent', () => {
  it('records an allow (exit 0)', async () => {
    const r = await runEvent({ a: 1 }, { hookPath: exit0 });
    expect(r).toMatchObject({ exitCode: 0, blocked: false, stdout: '', stderr: '' });
    expect(r.error).toBeUndefined();
    expect(r.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('records a block (exit 2) with stderr', async () => {
    const r = await runEvent({ a: 1 }, { hookPath: exit2 });
    expect(r).toMatchObject({ exitCode: 2, blocked: true });
    expect(r.stderr).toBe('HEXPROOF BLOCKED [HXP-A1-001] stub\n');
    expect(r.error).toBeUndefined();
  });

  it('treats exit 1 as a bad-exit replay failure, not a block', async () => {
    const r = await runEvent({}, { hookPath: exit1 });
    expect(r).toMatchObject({ exitCode: 1, blocked: false, error: 'bad-exit' });
    expect(r.stderr).toBe('boom\n');
  });

  it('kills a child that exceeds the timeout and records error timeout', async () => {
    const t0 = Date.now();
    const r = await runEvent({}, { hookPath: sleeper, timeoutMs: 300 });
    expect(r).toMatchObject({ exitCode: null, blocked: false, error: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('records a spawn failure', async () => {
    const r = await runEvent({}, { hookPath: exit0, nodePath: join(dir, 'no-such-node') });
    expect(r).toMatchObject({ exitCode: null, blocked: false, error: 'spawn' });
  });

  it('survives garbage output', async () => {
    const r = await runEvent({}, { hookPath: garbage });
    expect(r.exitCode).toBe(0);
    expect(typeof r.stdout).toBe('string');
    expect(typeof r.stderr).toBe('string');
  });

  it('writes the payload as JSON on stdin and closes it', async () => {
    const payload = { tool_name: 'x', tool_input: { s: 'caf\u00e9 \u{1F680}' } };
    const r = await runEvent(payload, { hookPath: echoIn });
    expect(JSON.parse(r.stdout)).toEqual(payload);
  });

  it('runs with PATH only and a fresh temp working directory (6.6)', async () => {
    const r = await runEvent({}, { hookPath: envDump });
    const out = JSON.parse(r.stdout) as { keys: string[]; cwd: string };
    expect(out.keys.filter((k) => !['PATH', 'PWD', 'SHLVL', '_', 'OLDPWD'].includes(k))).toEqual([]);
    expect(out.keys).not.toContain('HOME');
    expect(out.cwd).toContain('hexproof-replay-');
    expect(out.cwd).not.toBe(process.cwd());
  });
});

describe('concurrency (6.8)', () => {
  it('never runs more than 8 at once, even when asked for more', async () => {
    let active = 0;
    let peak = 0;
    await mapPool(Array.from({ length: 40 }, (_, i) => i), 100, async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    });
    expect(peak).toBeLessThanOrEqual(8);
    expect(peak).toBeGreaterThan(1);
  });

  it('respects a smaller limit and keeps input order', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapPool([3, 1, 2, 5, 4], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, n));
      active--;
      return n * 10;
    });
    expect(out).toEqual([30, 10, 20, 50, 40]);
    expect(peak).toBe(2);
  });

  it('runEvents returns one result per payload in order', async () => {
    const res = await runEvents([{ n: 1 }, { n: 2 }, { n: 3 }], { hookPath: echoIn, concurrency: 3 });
    expect(res.map((r) => (JSON.parse(r.stdout) as { n: number }).n)).toEqual([1, 2, 3]);
  });
});
