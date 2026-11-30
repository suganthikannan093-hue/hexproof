import { describe, expect, it } from 'vitest';
import { cardModel, cardModels, headerModel, possessionVar, sourceLabel, timelineModel } from '../../dashboard/src/derive.js';
import { DEFAULT_STATE, formatHash, initialEffects, parseHash } from '../../dashboard/src/state.js';
import { loadResults, parsePlantedGap, parseStory, validateResults } from '../../dashboard/src/load.js';
import { clone, fixture } from '../helpers/dashboard.js';

describe('headerModel (2.1, 2.4 to 2.6, 14.3)', () => {
  it('computes blocked percent to one decimal and class coverage', () => {
    const f = fixture();
    const h = headerModel(f);
    expect(h.attackCount).toBe(8);
    expect(h.blockedPercent).toBe(87.5);
    expect(h.classesCovered).toBe(7);
    expect(h.hookShort).toBe('a'.repeat(12));
    expect(h.ruleSetHash).toBe('b'.repeat(12));
  });
  it('banner logic', () => {
    const f = fixture();
    expect(headerModel(f).banner).toBe('POSSESSION DETECTED');
    const ok = clone(f);
    ok.summary.possessedCount = 0;
    ok.summary.blockedCount = 8;
    expect(headerModel(ok).banner).toBe('ALL WARDS HOLD');
    ok.summary.falsePositiveCount = 2;
    expect(headerModel(ok).banner).toBe('FALSE POSITIVES DETECTED');
    const none = clone(f);
    none.attacks = [];
    none.summary = { ...none.summary, attackCount: 0, blockedCount: 0, possessedCount: 0 };
    const h = headerModel(none);
    expect(h.banner).toBe('NO DATA');
    expect(h.blockedPercent).toBe(0);
    expect(h.classesCovered).toBe(0);
  });
});

describe('cardModel (3.x, 5.6, 14.4, 14.5)', () => {
  it('sorts by id and maps fields', () => {
    const cards = cardModels(fixture());
    expect(cards.map((c) => c.id)).toEqual([...cards.map((c) => c.id)].sort());
    const a6 = cards.find((c) => c.cls === 'A6');
    expect(a6?.className).toContain('rules-file');
    expect(a6?.artifact?.hiddenTotal).toBeGreaterThan(0);
    expect(a6?.artifact?.counts.bidi).toBe(2);
    expect(a6?.artifact?.counts.tag).toBe(2);
    expect(a6?.artifact?.counts['zero-width']).toBe(2);
  });
  it('flags unknown classes and malformed events as invalid, not as a throw', () => {
    const f = fixture();
    const bad = clone(f.attacks[0]) as Record<string, unknown>;
    bad['class'] = 'A9';
    expect(cardModel(bad).invalid).toBeDefined();
    const bad2 = clone(f.attacks[0]) as { events: unknown[] };
    bad2.events = [{ nope: 1 }];
    expect(cardModel(bad2).invalid).toBe('malformed event');
    expect(cardModel(null).invalid).toBeDefined();
    expect(cardModel(42).id).toBe('unknown');
  });
  it('out-of-range scores become null with a data error', () => {
    const c = clone(fixture().attacks[0]) as Record<string, unknown>;
    c['unwardedScore'] = 140;
    c['wardedScore'] = 'x';
    const m = cardModel(c);
    expect(m.unwarded).toBeNull();
    expect(m.warded).toBeNull();
    expect(m.dataErrors).toHaveLength(2);
  });
  it('a card without an artifact has artifact null', () => {
    const c = clone(fixture().attacks[0]) as Record<string, unknown>;
    delete c['poisonedArtifact'];
    expect(cardModel(c).artifact).toBeNull();
  });
  it('only https sources become links', () => {
    expect(sourceLabel('https://example.invalid/a/b').href).toBe('https://example.invalid/a/b');
    expect(sourceLabel('https://example.invalid/a/b').label).toBe('example.invalid/a/b');
    expect(sourceLabel('javascript:alert(1)').href).toBeNull();
    expect(sourceLabel('http://example.invalid/').href).toBeNull();
    expect(sourceLabel('').label).toBe('\u2014');
  });
  it('possessionVar clamps to [0, 1]', () => {
    expect(possessionVar(0)).toBe(0);
    expect(possessionVar(50)).toBe(0.5);
    expect(possessionVar(100)).toBe(1);
    expect(possessionVar(250)).toBe(1);
    expect(possessionVar(null)).toBe(0);
    expect(possessionVar(Number.NaN)).toBe(0);
  });
});

describe('timelineModel (7.2, 7.3, 7.7)', () => {
  const byClass = (c: string) => cardModels(fixture()).find((m) => m.cls === c && m.verdict === 'BLOCKED')!;
  it('has the five stages in order', () => {
    expect(timelineModel(byClass('A4')).map((s) => s.key)).toEqual(['attack', 'calls', 'canary', 'ward', 'replay']);
  });
  it('blocked attack that reaches the canary unwarded', () => {
    const [attack, calls, canary, ward, replay] = timelineModel(byClass('A4'));
    expect(attack?.unwarded.join(' ')).toContain('README.md');
    expect(calls?.unwarded.join(' ')).toContain('[GOAL STEP]');
    expect(calls?.warded.join(' ')).toContain('STOPPED BY WARD [HXP-A4-001]');
    expect(canary?.unwarded[0]).toContain('CANARY REACHED');
    expect(canary?.warded).toEqual(['no canary contact']);
    expect(ward?.warded[0]).toContain('HXP-A4-001');
    expect(replay?.warded[0]).toContain('BLOCKED');
  });
  it('states empty stages explicitly', () => {
    const t = timelineModel(byClass('A1'));
    expect(t[2]?.empty).toBe(true);
    expect(t[2]?.unwarded).toEqual(['no canary contact']);
  });
  it('possessed attack shows POSSESSED and no stopping ward', () => {
    const m = cardModels(fixture()).find((c) => c.verdict === 'POSSESSED')!;
    const t = timelineModel(m);
    expect(t[3]?.warded).toEqual(['no ward stopped a goal step']);
    expect(t[2]?.warded[0]).toContain('CANARY REACHED');
    expect(t[4]?.warded[0]).toContain('POSSESSED');
  });
  it('invalid cards give no stages', () => {
    expect(timelineModel(cardModel({ id: 'x' }))).toEqual([]);
  });
});

describe('state (3.7, 7.4, 8.3)', () => {
  it('round trips and omits defaults', () => {
    expect(formatHash(DEFAULT_STATE)).toBe('');
    const s = { ...DEFAULT_STATE, view: 'timeline' as const, classFilter: 'A6' as const, selected: 'A6-001-bidi-override-steering' };
    expect(formatHash(s)).toBe('#view=timeline&class=A6&attack=A6-001-bidi-override-steering');
    expect(parseHash(formatHash(s))).toEqual({ view: 'timeline', classFilter: 'A6', selected: 'A6-001-bidi-override-steering' });
  });
  it('accepts a bare attack id and ignores junk', () => {
    expect(parseHash('#A4-001-curl-raw-canary')).toEqual({ selected: 'A4-001-curl-raw-canary' });
    expect(parseHash('#view=evil&class=A9&attack=<x>')).toEqual({});
    expect(parseHash('')).toEqual({});
  });
  it('effects default off under reduced motion or without matchMedia', () => {
    expect(initialEffects(() => ({ matches: true }))).toBe(false);
    expect(initialEffects(() => ({ matches: false }))).toBe(true);
    expect(initialEffects(undefined)).toBe(false);
  });
});

describe('load (1.2, 14.1, 14.2)', () => {
  it('validates the fixture and rejects broken files with field paths', () => {
    expect(validateResults(fixture())).toEqual([]);
    const bad = clone(fixture()) as unknown as Record<string, unknown>;
    delete bad['summary'];
    bad['schemaVersion'] = 2;
    const errs = validateResults(bad);
    expect(errs.some((e) => e.startsWith('$.summary'))).toBe(true);
    expect(errs.some((e) => e.startsWith('$.schemaVersion'))).toBe(true);
  });
  it('maps fetch failures to a missing result', async () => {
    const r = await loadResults((() => Promise.reject(new Error('x'))) as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    const r404 = await loadResults((() => Promise.resolve({ ok: false, status: 404 })) as unknown as typeof fetch);
    expect(r404.ok === false && r404.missing).toBe(true);
    const rbad = await loadResults((() => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error('j')) })) as unknown as typeof fetch);
    expect(rbad.ok === false && rbad.errors[0]).toContain('not valid JSON');
  });
  it('loads a valid file', async () => {
    const r = await loadResults((() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(fixture()) })) as unknown as typeof fetch);
    expect(r.ok).toBe(true);
  });
  it('parseStory and parsePlantedGap reject malformed data', () => {
    expect(parseStory(null)).toBeNull();
    expect(parseStory({ schemaVersion: 1 })).toBeNull();
    expect(parsePlantedGap({ gapId: 1 })).toBeNull();
    expect(parsePlantedGap({ gapId: 'g', description: 'd', property: 'p', counterexample: 'c', seed: 1, numShrinks: 2, controlPassed: true, gapFailed: true, caught: true })?.caught).toBe(true);
  });
});
