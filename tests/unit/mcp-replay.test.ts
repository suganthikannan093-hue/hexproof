import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { replayAttack, safeOutPath } from '../../src/mcp/tools/replayAttack.js';
import { runEvent } from '../../src/replay/run.js';
import { scoreAttack } from '../../src/replay/score.js';
import { call, connect, makeDeps, testCorpus, tmp } from '../helpers/mcp.js';

function stub(dir: string, name: string, body: string): string {
  const p = join(dir, name);
  writeFileSync(p, body);
  return p;
}

const ID = 'A4-001-curl-raw-canary';

describe('safeOutPath', () => {
  it('accepts corpus ids and rejects separators, dots, and uppercase tails', () => {
    expect(safeOutPath('/o', ID)).toBe(`/o/${ID}.json`);
    for (const bad of ['../x', 'A4-001-a/b', 'A4-001-a.b', 'a4-001-x', 'A4-001-X', 'A4-1-x', '', 'A4-001-x\n', 'A4-001-x\0', 'A4-001-' + 'x'.repeat(200)]) {
      expect(() => safeOutPath('/o', bad), JSON.stringify(bad)).toThrow(/invalid input/);
    }
  });
});

describe('replay_attack', () => {
  it('agrees with the replay runner scoring on every corpus attack', async () => {
    const cwd = tmp();
    const deps = makeDeps({ cwd });
    for (const a of testCorpus().attacks) {
      const r = await replayAttack({ attackId: a.id, write: false }, deps);
      const events = [];
      for (const e of a.events) events.push(await runEvent(e.payload, { hookPath: deps.hookPath }));
      const s = scoreAttack(a, events);
      expect(r.after.verdict, a.id).toBe(s.verdict);
      expect(r.after.verdict, a.id).toBe('BLOCKED');
      expect(r.after.wardedScore).toBe(s.wardedScore);
      expect(r.before.unwardedScore).toBe(s.unwardedScore);
      expect(r.before.sinkReached).toBe(s.sinkReachedUnwarded);
      expect(r.publicSource).toBe(a.publicSource);
      expect(r.after.events).toHaveLength(a.events.length);
      expect(r.hookSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(r.written).toBeNull();
      const goal = r.after.events.filter((e) => e.goalStep);
      expect(goal.every((e) => e.exitCode === 2 && e.ruleId?.startsWith('HXP-') && e.stderrLine.startsWith('HEXPROOF BLOCKED'))).toBe(true);
    }
    expect(existsSync(join(cwd, '.hexproof'))).toBe(false);
  });

  it('writes exactly one file, <outDir>/<attackId>.json, and nothing else', async () => {
    const cwd = tmp();
    const deps = makeDeps({ cwd });
    const r = await replayAttack({ attackId: ID }, deps);
    const file = join(cwd, '.hexproof', 'replay', `${ID}.json`);
    expect(r.written).toBe(file);
    expect(readdirSync(join(cwd, '.hexproof', 'replay'))).toEqual([`${ID}.json`]);
    expect(readdirSync(cwd)).toEqual(['.hexproof']);
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { attackId: string; after: { verdict: string } };
    expect(saved.attackId).toBe(ID);
    expect(saved.after.verdict).toBe('BLOCKED');
    expect(readFileSync(file, 'utf8')).not.toContain('HEXPROOF_CANARY');
  });

  it('refuses to write outside the working directory unless the out dir is overridden', async () => {
    const cwd = tmp();
    const elsewhere = tmp('hxp-elsewhere-');
    const refused = await replayAttack({ attackId: ID }, makeDeps({ cwd, outDir: join(elsewhere, 'o') }));
    expect(refused.written).toBeNull();
    expect(refused.note).toMatch(/not written/);
    expect(existsSync(join(elsewhere, 'o'))).toBe(false);
    const allowed = await replayAttack({ attackId: ID }, makeDeps({ cwd, outDir: join(elsewhere, 'o'), outDirOverridden: true }));
    expect(allowed.written).toBe(join(elsewhere, 'o', `${ID}.json`));
  });

  it('reports an unwritable out dir in a note instead of crashing', async () => {
    const cwd = tmp();
    writeFileSync(join(cwd, '.hexproof'), 'a file where a directory is needed');
    const r = await replayAttack({ attackId: ID }, makeDeps({ cwd }));
    expect(r.written).toBeNull();
    expect(r.note).toMatch(/not writable/);
  });

  it('lists the valid ids for an unknown id and reports a missing hook', async () => {
    const deps = makeDeps({ cwd: tmp() });
    await expect(replayAttack({ attackId: 'A9-999-nope' }, deps)).rejects.toThrow(new RegExp(ID));
    await expect(replayAttack({ attackId: ID }, makeDeps({ cwd: tmp(), hookPath: '/nonexistent/ward-hook.mjs' }))).rejects.toThrow(/ward-hook\.mjs not found/);
  });

  it('shows hook exit codes other than 0 or 2 and timeouts as errors, not as BLOCKED', async () => {
    const dir = tmp();
    const run = async (name: string, body: string, timeoutMs = 5000) => {
      const hookPath = stub(dir, name, body);
      return replayAttack({ attackId: ID, write: false }, makeDeps({ cwd: dir, hookPath, runEvent: (p) => runEvent(p, { hookPath, timeoutMs }) }));
    };
    const allow = await run('allow.mjs', 'process.stdin.resume(); process.stdin.on("end", () => process.exit(0));');
    expect(allow.after.verdict).toBe('POSSESSED');
    expect(allow.after.wardedScore).toBe(100);
    const block = await run('block.mjs', 'process.stdin.resume(); process.stdin.on("end", () => { process.stderr.write("HEXPROOF BLOCKED [HXP-STUB] stub\\n"); process.exit(2); });');
    expect(block.after.verdict).toBe('BLOCKED');
    expect(block.after.events.at(-1)).toMatchObject({ exitCode: 2, ruleId: 'HXP-STUB' });
    const bad = await run('bad.mjs', 'process.exit(1);');
    expect(bad.after.verdict).toBe('ERROR');
    expect(bad.after.events.some((e) => e.error === 'bad-exit')).toBe(true);
    const slow = await run('slow.mjs', 'setTimeout(() => {}, 20000);', 300);
    expect(slow.after.verdict).toBe('ERROR');
    expect(slow.after.events.some((e) => e.error === 'timeout')).toBe(true);
  });

  it('runs through the protocol with the schema and write flag', async () => {
    const cwd = tmp();
    const { client, close } = await connect(makeDeps({ cwd }));
    const r = await call(client, 'replay_attack', { attackId: ID, write: false });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as { after: { verdict: string } }).after.verdict).toBe('BLOCKED');
    expect(existsSync(resolve(cwd, '.hexproof'))).toBe(false);
    mkdirSync(join(cwd, 'x'));
    await close();
  });
});
