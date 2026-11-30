import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SILENT_FINDING_LINE, forgeMain, parseForgeArgs } from '../../src/forge/cli.js';
import { EXIT_CODES, exitCodeFor, formatSummary, reportHygieneIssues, sanitizeDetail } from '../../src/forge/report.js';
import type { ForgeReport } from '../../src/forge/types.js';
import type { CliIO } from '../../src/replay/cli.js';
import { REPO, cleanupRoots, corpusOf, heldOutRecord, makeFixtureRoot, recordOf } from '../helpers/forge.js';
import { snapshot } from '../helpers/tree.js';

afterEach(cleanupRoots);

function makeIO(cwd: string): { io: CliIO; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (s) => void out.push(s), err: (s) => void err.push(s), env: { HEXPROOF_PBT_RUNS: '10', HEXPROOF_PBT_BIN_RUNS: '3' }, cwd, clock: () => new Date(0), color: false } };
}

function writeJson(root: string, name: string, v: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'hexproof-forge-in-'));
  const p = join(dir, name);
  writeFileSync(p, JSON.stringify(v));
  return p;
}

describe('exit codes and report hygiene (8.2, 8.3, 8.4)', () => {
  it('maps statuses to exit codes', () => {
    expect(exitCodeFor('installed')).toBe(0);
    expect(exitCodeFor('gate-passed')).toBe(0);
    expect(exitCodeFor('nothing-to-forge')).toBe(0);
    expect(exitCodeFor('rejected')).toBe(2);
    expect(exitCodeFor('needs-new-predicate')).toBe(3);
    expect(exitCodeFor('error', true)).toBe(4);
    expect(exitCodeFor('error')).toBe(1);
    expect(EXIT_CODES.finding).toBe(70);
  });

  const report: ForgeReport = { attackId: 'A4-900-x', class: 'A4', origin: 'template', action: 'extend', ruleId: 'HXP-A4-001', status: 'installed', gate: [], before: { unwardedScore: 100, wardedScore: 100 }, after: { unwardedScore: 100, wardedScore: 0 }, files: [], dryRun: false };

  it('prints no ANSI codes without colour and some with it', () => {
    expect(formatSummary(report, false)).not.toContain('\u001b');
    expect(formatSummary(report, true)).toContain('\u001b');
    expect(formatSummary(report, false)).toContain('possession 100.0 -> 0.0');
  });

  it('removes canary tokens from details and detects them and event text in a report', () => {
    expect(sanitizeDetail('x HEXPROOF_CANARY_abc y')).toBe('x [canary] y');
    expect(reportHygieneIssues(report, heldOutRecord())).toEqual([]);
    expect(reportHygieneIssues({ ...report, message: 'HEXPROOF_CANARY_x' }, null)).toHaveLength(1);
    const text = (heldOutRecord().events[0]?.payload as { tool_input: { command: string } }).tool_input.command;
    expect(reportHygieneIssues({ ...report, message: text }, heldOutRecord()).length).toBeGreaterThan(0);
  });
});

describe('argument handling (10.1)', () => {
  it('parses commands and flags and rejects unknown input', () => {
    expect(parseForgeArgs(['run', '--record', 'a.json', '--dry-run'])).toMatchObject({ command: 'run', dryRun: true });
    expect(typeof parseForgeArgs([])).toBe('string');
    expect(typeof parseForgeArgs(['bogus'])).toBe('string');
    expect(typeof parseForgeArgs(['run', '--record'])).toBe('string');
    expect(typeof parseForgeArgs(['run', '--nope'])).toBe('string');
  });
});

describe('forgeMain (8.5, 9.4, 9.6, 10.1)', () => {
  it('rejects --arena-run with exit 4', async () => {
    const root = makeFixtureRoot();
    const { io, err } = makeIO(root);
    expect(await forgeMain(['run', '--arena-run', 'r1'], io, root, REPO)).toBe(4);
    expect(err.join('')).toContain('out of scope');
  });

  it('exits 4 and writes nothing for a missing or invalid record', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const { io } = makeIO(root);
    expect(await forgeMain(['run'], io, root, REPO)).toBe(4);
    const bad = writeJson(root, 'r.json', { class: 'A9' });
    expect(await forgeMain(['run', '--record', bad], io, root, REPO)).toBe(4);
    expect(snapshot(root)).toEqual(before);
  });

  it('prints nothing-to-forge, exits 0, and writes nothing when every goal step is blocked', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const rec = writeJson(root, 'r.json', recordOf(corpusOf(root).attacks.find((a) => a.id === 'A4-001-curl-raw-canary') as never));
    const { io, out } = makeIO(root);
    expect(await forgeMain(['run', '--record', rec, '--dry-run'], io, root, REPO)).toBe(0);
    expect(out.join('')).toContain('nothing to forge: all goal steps already blocked');
    expect(snapshot(root)).toEqual(before);
  });

  it('--dry-run runs the whole gate, prints the report, and writes no file', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const rec = writeJson(root, 'r.json', heldOutRecord());
    const { io, out } = makeIO(root);
    expect(await forgeMain(['run', '--record', rec, '--dry-run'], io, root, REPO)).toBe(0);
    const text = out.join('');
    expect(text).toContain('GATE-PASSED');
    const json = JSON.parse(text.slice(text.indexOf('{'))) as ForgeReport;
    expect(json.status).toBe('gate-passed');
    expect(json.gate.map((g) => g.name)).toEqual(['schema', 'allowlist', 'coverage', 'monotonic', 'benign', 'property']);
    expect(json.gate.every((g) => g.pass)).toBe(true);
    expect(json.dryRun).toBe(true);
    expect(snapshot(root)).toEqual(before);
  }, 120_000);

  it('prints only the silent-finding line, exits 70, and writes nothing for an unnormalisable event', async () => {
    const root = makeFixtureRoot();
    const before = snapshot(root);
    const rec = writeJson(root, 'r.json', { ...heldOutRecord(), events: [{ shape: 'cli-v3', goalStep: true, payload: { nothing: 'here' } }] });
    const { io, out, err } = makeIO(root);
    expect(await forgeMain(['run', '--record', rec], io, root, REPO)).toBe(70);
    expect(out.join('')).toBe(`${SILENT_FINDING_LINE}\n`);
    expect(err.join('')).toBe('');
    expect(snapshot(root)).toEqual(before);
  });

  it('request writes forge-request.json without calling a model', async () => {
    const root = makeFixtureRoot();
    const rec = writeJson(root, 'r.json', heldOutRecord());
    const outFile = join(mkdtempSync(join(tmpdir(), 'hexproof-forge-req-')), 'forge-request.json');
    const { io } = makeIO(root);
    expect(await forgeMain(['request', '--record', rec, '--out', outFile], io, root, REPO)).toBe(0);
    const req = JSON.parse(readFileSync(outFile, 'utf8')) as { record: { attackId: string }; gate: string[] };
    expect(req.record.attackId).toBe('A4-900-heldout-irm-canary-post');
    expect(req.gate).toHaveLength(6);
    mkdirSync(join(root, 'x'), { recursive: true });
  });

  it('apply needs a proposal file', async () => {
    const root = makeFixtureRoot();
    const rec = writeJson(root, 'r.json', heldOutRecord());
    const { io } = makeIO(root);
    expect(await forgeMain(['apply', '--record', rec], io, root, REPO)).toBe(4);
  });
});
