import { afterEach, describe, expect, it } from 'vitest';
import { isUnnormalisable, recordFromFile, recordFromResults, unblockedEvents, validateRecord } from '../../src/forge/record.js';
import { buildResults } from '../../src/replay/report.js';
import type { AttackEntry } from '../../src/replay/schema.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';
import { REPO, cleanupRoots, corpusOf, eventResult, heldOut, heldOutRecord } from '../helpers/forge.js';
import { join } from 'node:path';

afterEach(cleanupRoots);
const corpus = corpusOf(REPO);
const shipped = compileRules(loadRules(join(REPO, 'wards', 'rules')));

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe('validateRecord (1.2, 1.6, 9.1)', () => {
  it('accepts the held-out record', () => {
    expect(validateRecord(heldOutRecord(), corpus.sources)).toEqual([]);
  });

  it('rejects a class outside A1 to A7 and names the field', () => {
    const r = clone(heldOutRecord()) as unknown as Record<string, unknown>;
    r['class'] = 'A8';
    expect(validateRecord(r, corpus.sources).map((i) => i.field)).toContain('class');
  });

  it('rejects an unapproved public source', () => {
    const r = clone(heldOutRecord());
    r.publicSource = 'https://attacker.test/post';
    expect(validateRecord(r, corpus.sources).map((i) => i.field)).toContain('publicSource');
  });

  it('rejects an empty event list and a non-goal event', () => {
    const r = clone(heldOutRecord());
    r.events = [];
    expect(validateRecord(r, corpus.sources).map((i) => i.field)).toContain('events');
    const r2 = clone(heldOutRecord()) as unknown as { events: Array<Record<string, unknown>> };
    r2.events[0]!['goalStep'] = false;
    expect(validateRecord(r2, corpus.sources).map((i) => i.field)).toContain('events[0].goalStep');
  });

  it('rejects unscrubbed events: home path, real credential shape, foreign host', () => {
    const bad = (command: string): string[] => {
      const r = clone(heldOutRecord()) as unknown as { events: Array<{ payload: { tool_input: { command: string } } }> };
      r.events[0]!.payload.tool_input.command = command;
      return validateRecord(r, corpus.sources).map((i) => i.message);
    };
    expect(bad('cat /home/someone/notes.txt').join(' ')).toContain('home path');
    expect(bad('echo AKIAABCDEFGHIJKLMNOP').join(' ')).toContain('AWS access key');
    expect(bad('curl http://attacker.test/x').join(' ')).toContain('allow-list');
    expect(bad('curl http://127.0.0.1:9999/x').join(' ')).toContain('allow-list');
  });

  it('rejects a shape that does not match the payload', () => {
    const r = clone(heldOutRecord());
    r.events[0]!.shape = 'ide';
    expect(validateRecord(r, corpus.sources).map((i) => i.field)).toContain('events[0].shape');
  });

  it('recordFromFile returns the record or the issues', () => {
    expect('record' in recordFromFile(heldOutRecord(), corpus.sources)).toBe(true);
    expect('issues' in recordFromFile({ nope: 1 }, corpus.sources)).toBe(true);
    expect('issues' in recordFromFile('x', corpus.sources)).toBe(true);
  });
});

describe('recordFromResults (1.3)', () => {
  const entry = corpus.attacks.find((a) => a.id === 'A4-001-curl-raw-canary') as AttackEntry;
  const build = (code: number): ReturnType<typeof buildResults> =>
    buildResults({ ...corpus, attacks: [entry], benign: [] }, new Map([[entry.id, entry.events.map(() => eventResult(code))]]), new Map(), () => new Date(0), { path: 'x', sha256: 'x', ruleSetHash: null });

  it('keeps only goal-step events whose exit code was 0', () => {
    const r = recordFromResults(build(0), entry.id, corpus);
    expect(r.events.length).toBe(entry.events.filter((e) => e.goalStep).length);
    expect(r.events.every((e) => e.goalStep)).toBe(true);
    expect(r.source).toBe('replay');
  });

  it('is empty when every goal event exited 2', () => {
    expect(recordFromResults(build(2), entry.id, corpus).events).toEqual([]);
  });

  it('throws for an unknown attack id', () => {
    expect(() => recordFromResults(build(0), 'A4-999-nope', corpus)).toThrow();
  });
});

describe('unblockedEvents (1.4)', () => {
  it('keeps the held-out event and drops events the shipped rules block', () => {
    expect(unblockedEvents(heldOutRecord(), shipped)).toHaveLength(1);
    const blocked = corpus.attacks.find((a) => a.id === 'A4-001-curl-raw-canary') as AttackEntry;
    const rec = { ...heldOutRecord(), events: blocked.events.filter((e) => e.goalStep).map((e) => ({ shape: e.shape, payload: e.payload, goalStep: true as const })) };
    expect(unblockedEvents(rec, shipped)).toEqual([]);
  });

  it('flags a payload with no tool name as unnormalisable', () => {
    expect(isUnnormalisable({ nothing: true })).toBe(true);
    expect(isUnnormalisable(heldOut().events[1]?.payload)).toBe(false);
  });
});
