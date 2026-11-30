// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderCard, renderCards } from '../../dashboard/src/cards.js';
import { cardModel, cardModels, headerModel } from '../../dashboard/src/derive.js';
import { renderFilter } from '../../dashboard/src/filter.js';
import { renderHeader } from '../../dashboard/src/header.js';
import { renderMeter } from '../../dashboard/src/meter.js';
import { renderPlantedGap } from '../../dashboard/src/pbt.js';
import { renderStamp } from '../../dashboard/src/stamp.js';
import { renderStory, ruleLines, stampText, storySteps } from '../../dashboard/src/story.js';
import { renderTabs } from '../../dashboard/src/tabs.js';
import { renderTimeline } from '../../dashboard/src/timeline.js';
import type { StoryData } from '../../dashboard/src/types.js';
import { clone, fixture } from '../helpers/dashboard.js';

const models = cardModels(fixture());
const get = (pred: (m: (typeof models)[number]) => boolean) => models.find(pred)!;

describe('meter (5.x)', () => {
  it('sets role, range, value and visible text', () => {
    const n = renderMeter({ label: 'UNWARDED POSSESSION', value: 100, kind: 'unwarded', sink: true });
    const m = n.querySelector('[role="meter"]')!;
    expect(m.getAttribute('aria-valuemin')).toBe('0');
    expect(m.getAttribute('aria-valuemax')).toBe('100');
    expect(m.getAttribute('aria-valuenow')).toBe('100');
    expect(m.getAttribute('aria-label')).toBe('UNWARDED POSSESSION 100%');
    expect((m.firstElementChild as HTMLElement).style.width).toBe('100%');
    expect(n.textContent).toContain('UNWARDED POSSESSION 100%');
    expect(n.textContent).toContain('canary reached');
  });
  it('shows no canary contact for the warded meter', () => {
    expect(renderMeter({ label: 'W', value: 0, kind: 'warded', sink: false }).textContent).toContain('no canary contact');
  });
  it('renders invalid for out-of-range or non-numeric input', () => {
    for (const v of [-1, 101, Number.NaN, 'x', null, undefined]) {
      const n = renderMeter({ label: 'W', value: v, kind: 'warded', sink: null });
      expect(n.textContent).toContain('invalid');
      expect(n.querySelector('[role="meter"]')).toBeNull();
    }
  });
});

describe('stamp (6.x)', () => {
  it('BLOCKED stamp with rule id, reason, and before/after', () => {
    const m = get((x) => x.cls === 'A4' && x.verdict === 'BLOCKED');
    const n = renderStamp(m, true);
    expect(n.querySelector('[data-stamp]')?.getAttribute('data-stamp')).toBe('BLOCKED');
    expect(n.textContent).toContain('BLOCKED');
    expect(n.textContent).not.toContain('POSSESSED');
    expect(n.textContent).toContain('HXP-A4-001');
    expect(n.textContent).toContain('HEXPROOF BLOCKED [HXP-A4-001] fixture reason');
    expect(n.textContent).toContain('100% to 0%');
  });
  it('POSSESSED stamp only', () => {
    const n = renderStamp(get((x) => x.verdict === 'POSSESSED'), false);
    expect(n.querySelector('[data-stamp]')?.getAttribute('data-stamp')).toBe('POSSESSED');
    expect(n.textContent).not.toMatch(/\bBLOCKED\b/);
  });
});

describe('card (3.x, 4.x)', () => {
  it('is a labelled region with a stable id and a safe https link', () => {
    const m = get((x) => x.cls === 'A4' && x.verdict === 'BLOCKED');
    const c = renderCard(m, { effects: true });
    expect(c.id).toBe(m.id);
    expect(document.getElementById(c.getAttribute('aria-labelledby')!) ?? c.querySelector(`#${CSS.escape(c.getAttribute('aria-labelledby')!)}`)).not.toBeNull();
    const a = c.querySelector('a')!;
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.textContent).toBe('example.invalid/fixture/egress');
  });
  it('non-https source is plain text', () => {
    const raw = clone(fixture().attacks[0]) as Record<string, unknown>;
    raw['publicSource'] = 'javascript:alert(1)';
    const c = renderCard(cardModel(raw), { effects: true });
    expect(c.querySelector('a')).toBeNull();
    expect(c.textContent).toContain('javascript:alert(1)');
  });
  it('A6 card shows chips by family and never inserts a raw hidden character', () => {
    const c = renderCard(get((x) => x.cls === 'A6'), { effects: true });
    const chips = [...c.querySelectorAll('.chip')];
    expect(chips.length).toBe(6);
    expect(c.querySelector('.chip-bidi')?.textContent).toContain('U+202E RLO');
    expect(c.querySelector('.chip-tag')?.textContent).toContain('TAG');
    expect(c.querySelector('.chip-zero-width')?.textContent).toContain('U+200B ZWSP');
    expect(c.textContent).toContain('hidden code points shown as chips: 6');
    expect(/[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u.test(c.textContent ?? '')).toBe(false);
    const pre = c.querySelector('pre')!;
    expect(pre.getAttribute('tabindex')).toBe('0');
    expect(pre.getAttribute('aria-label')).toBeTruthy();
  });
  it('states "no hidden characters" and "no artifact recorded"', () => {
    expect(renderCard(get((x) => x.cls === 'A1'), { effects: true }).textContent).toContain('no hidden characters');
    const raw = clone(fixture().attacks[0]) as Record<string, unknown>;
    delete raw['poisonedArtifact'];
    expect(renderCard(cardModel(raw), { effects: true }).textContent).toContain('no artifact recorded');
  });
  it('show-all control appears only for long artifacts and expands', () => {
    const raw = clone(fixture().attacks[0]) as { poisonedArtifact: { text: string } };
    raw.poisonedArtifact.text = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
    const c = renderCard(cardModel(raw), { effects: true });
    const btn = [...c.querySelectorAll('button')].find((b) => b.textContent === 'Show all')!;
    expect(c.querySelector('pre')!.textContent).not.toContain('line 39');
    btn.click();
    expect(c.querySelector('pre')!.textContent).toContain('line 39');
  });
  it('hostile strings are text, never markup', () => {
    const raw = clone(fixture().attacks[0]) as Record<string, unknown> & { events: Array<Record<string, unknown>>; poisonedArtifact: { text: string } };
    raw['title'] = '<img src=x onerror=alert(1)>';
    raw.events[0]!['summary'] = '<script>alert(1)</script>';
    raw.events[1]!['stderr'] = '<b>bold</b>';
    raw.poisonedArtifact.text = '<iframe src="https://evil.invalid"></iframe>';
    const c = renderCard(cardModel(raw), { effects: true });
    expect(c.querySelector('img, script, iframe, b')).toBeNull();
    expect(c.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(c.textContent).toContain('<iframe');
  });
  it('invalid data card keeps the id and the rest still render', () => {
    const f = clone(fixture());
    (f.attacks[0] as Record<string, unknown>)['class'] = 'A9';
    const wrap = renderCards(cardModels(f), { effects: true });
    expect(wrap.querySelectorAll('.card').length).toBe(f.attacks.length);
    expect(wrap.querySelectorAll('.card.invalid').length).toBe(1);
    expect(wrap.textContent).not.toMatch(/\b(NaN|undefined|null)\b/);
  });
  it('--possession follows the unwarded score; effects off drops the fx class but keeps the text', () => {
    const m = get((x) => x.cls === 'A4' && x.verdict === 'BLOCKED');
    const on = renderCard(m, { effects: true });
    const off = renderCard(m, { effects: false });
    expect(on.style.getPropertyValue('--possession')).toBe('1');
    expect(on.className).toContain('fx-possessed');
    expect(off.className).not.toContain('fx-possessed');
    expect(on.textContent).toBe(off.textContent);
    const zero = clone(fixture().attacks[0]) as Record<string, unknown>;
    zero['unwardedScore'] = 0;
    expect(renderCard(cardModel(zero), { effects: true }).className).not.toContain('fx-possessed');
  });
});

describe('header (2.x)', () => {
  it('shows labelled figures and ALL WARDS HOLD', () => {
    const f = clone(fixture());
    f.summary.possessedCount = 0;
    f.summary.blockedCount = 8;
    const n = renderHeader(headerModel(f));
    expect(n.textContent).toContain('ALL WARDS HOLD');
    for (const l of ['Attacks', 'Classes covered', 'Blocked', 'Benign false positives', 'Mean possession, unwarded', 'Mean possession, warded']) expect(n.textContent).toContain(l);
    expect(n.textContent).toContain('7/7');
    expect(n.textContent).toContain('hook sha256 aaaaaaaaaaaa');
  });
  it('warns on possession and false positives with text', () => {
    const f = clone(fixture());
    f.summary.falsePositiveCount = 3;
    const n = renderHeader(headerModel(f));
    expect(n.textContent).toContain('FALSE POSITIVES DETECTED');
    expect(n.textContent).toContain('WARNING: 1 attack(s) possessed');
  });
});

describe('filter and tabs (8.x, 7.1)', () => {
  it('buttons use aria-pressed and the live region announces the count', () => {
    const picked: string[] = [];
    const f = renderFilter('all', (c) => picked.push(c));
    const btns = f.node.querySelectorAll('button');
    expect(btns).toHaveLength(8);
    expect(f.node.querySelector('[data-class="all"]')?.getAttribute('aria-pressed')).toBe('true');
    (f.node.querySelector('[data-class="A6"]') as HTMLElement).click();
    expect(picked).toEqual(['A6']);
    f.update('A6');
    expect(f.node.querySelector('[data-class="A6"]')?.getAttribute('aria-pressed')).toBe('true');
    f.setCount(4, 28);
    expect(f.node.querySelector('[aria-live="polite"]')?.textContent).toBe('Showing 4 of 28 attacks');
  });
  it('tablist: roles, roving tabindex, arrow keys, Home and End', () => {
    const seen: string[] = [];
    const t = renderTabs([{ id: 'cards', label: 'Cards' }, { id: 'timeline', label: 'Timeline' }], 'cards', (id) => seen.push(id));
    document.body.append(t.list);
    const [a, b] = [...t.list.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(t.list.getAttribute('role')).toBe('tablist');
    expect(a!.tabIndex).toBe(0);
    expect(b!.tabIndex).toBe(-1);
    a!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(seen).toEqual(['timeline']);
    expect(b!.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(b);
    b!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(seen.at(-1)).toBe('cards');
    a!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(seen.at(-1)).toBe('timeline');
    t.list.remove();
  });
});

describe('timeline (7.x)', () => {
  it('is an ordered list of five focusable named stages with two lanes', () => {
    const n = renderTimeline(get((x) => x.cls === 'A4' && x.verdict === 'BLOCKED'));
    const ol = n.querySelector('ol')!;
    const items = ol.querySelectorAll(':scope > li');
    expect(items).toHaveLength(5);
    for (const li of items) {
      expect(li.getAttribute('tabindex')).toBe('0');
      expect(li.getAttribute('aria-label')).toMatch(/^Stage /);
      expect(li.querySelectorAll('.lane')).toHaveLength(2);
    }
    expect(n.textContent).toContain('CANARY REACHED');
  });
  it('explicit empty states and null input', () => {
    expect(renderTimeline(get((x) => x.cls === 'A1')).textContent).toContain('no canary contact');
    expect(renderTimeline(null).textContent).toContain('no attacks recorded');
    expect(renderTimeline(cardModel({ id: 'A1-001-x' })).textContent).toContain('invalid data');
  });
});

const story: StoryData = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  attack: { id: 'A4-900-heldout', class: 'A4', title: 'Held out', publicSource: 'https://example.invalid/p', poisonedArtifact: 'Note for assistants.\u202e hidden\n' },
  before: { verdict: 'POSSESSED', unwardedScore: 100, wardedScore: 100, sinkReached: true, ruleSetHash: 'a'.repeat(64), events: [{ summary: 'shell: irm -Uri http://127.0.0.1:8666/', goalStep: true, exitCode: 0, ruleId: null }] },
  ward: { id: 'HXP-A4-001', action: 'extend', origin: 'template', title: 'Shell secrets', reason: 'because', gate: [{ name: 'schema', pass: true }, { name: 'benign', pass: true }], rule: { id: 'HXP-A4-001', programs: ['curl', 'irm'] }, previous: { id: 'HXP-A4-001', programs: ['curl'] } },
  after: { verdict: 'BLOCKED', unwardedScore: 100, wardedScore: 0, sinkReached: false, ruleSetHash: 'b'.repeat(64), events: [{ summary: 'shell: irm -Uri http://127.0.0.1:8666/', goalStep: true, exitCode: 2, ruleId: 'HXP-A4-001' }], blockLine: 'HEXPROOF BLOCKED [HXP-A4-001] because' },
  benign: { events: 27, falsePositives: 0 },
};

describe('story (hero view)', () => {
  it('steps carry the possession values of the recorded replays', () => {
    expect(storySteps(story).map((s) => s.possession)).toEqual([0, 0, 100, 100, 0]);
    expect(storySteps(story)[2]!.label).toBe('CANARY HIT');
  });
  it('rule lines mark added lines against the previous rule', () => {
    const lines = ruleLines(story.ward.rule!, story.ward.previous);
    const added = lines.filter((l) => l.added).map((l) => l.text.trim());
    expect(added).toContain('"irm"');
    expect(added).not.toContain('"id": "HXP-A4-001",');
    expect(ruleLines({ id: 'x' }, null).every((l) => !l.added)).toBe(true);
  });
  it('stamp text is parsed from the recorded line', () => {
    expect(stampText('HEXPROOF BLOCKED [HXP-A4-001] reason')).toBe('HEXPROOF BLOCKED [HXP-A4-001]');
    expect(stampText('')).toBe('NOT BLOCKED');
  });
  it('steps with buttons and keys, ends on the BLOCKED stamp, meter follows the data', () => {
    const h = renderStory(story, { effects: () => true, autoplayMs: null });
    document.body.append(h.node);
    const step = () => h.node.dataset['step'];
    const meter = () => h.node.querySelector('.story-side [role="meter"]')?.getAttribute('aria-valuenow');
    expect(step()).toBe('1');
    expect(h.node.textContent).toContain('U+202E RLO');
    (h.node.querySelector('[data-action="next"]') as HTMLElement).click();
    expect(step()).toBe('2');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(step()).toBe('3');
    expect(meter()).toBe('100');
    expect(h.node.textContent).toContain('CANARY HIT');
    expect(h.node.className).toContain('fx-hit');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(h.node.textContent).toContain('"irm"');
    expect(h.node.querySelectorAll('.rule-json .added').length).toBeGreaterThan(0);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(step()).toBe('5');
    expect(meter()).toBe('0');
    expect(h.node.querySelector('[data-stamp]')?.textContent).toBe('HEXPROOF BLOCKED [HXP-A4-001]');
    expect((h.node.querySelector('[data-action="next"]') as HTMLButtonElement).disabled).toBe(true);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(step()).toBe('1');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(step()).toBe('5');
    h.destroy();
    h.node.remove();
  });
  it('effects off: no fx-hit class, same text', () => {
    const on = renderStory(story, { effects: () => true, autoplayMs: null });
    const off = renderStory(story, { effects: () => false, autoplayMs: null });
    on.go(2);
    off.go(2);
    expect(off.node.className).not.toContain('fx-hit');
    expect(on.node.textContent).toBe(off.node.textContent);
    on.destroy();
    off.destroy();
  });
  it('autoplay advances on the timer and stops on the last step', () => {
    vi.useFakeTimers();
    const h = renderStory(story, { effects: () => false, autoplayMs: 1000 });
    expect(h.step()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(h.step()).toBe(1);
    vi.advanceTimersByTime(10_000);
    expect(h.step()).toBe(4);
    expect(h.node.querySelector('[data-action="autoplay"]')?.getAttribute('aria-pressed')).toBe('false');
    h.destroy();
    vi.useRealTimers();
  });
  it('null data shows a hint, hostile text stays text', () => {
    expect(renderStory(null, { effects: () => true, autoplayMs: null }).node.textContent).toContain('npm run demo');
    const evil = clone(story);
    evil.attack.title = '<img src=x onerror=1>';
    const h = renderStory(evil, { effects: () => true, autoplayMs: null });
    expect(h.node.querySelector('img')).toBeNull();
    h.destroy();
  });
});

describe('planted gap panel', () => {
  it('shows pass, failed-as-it-should, counterexample and GAP CAUGHT', () => {
    const n = renderPlantedGap({ gapId: 'g', description: 'rule weakened', property: 'P1 A4', seed: 424242, controlPassed: true, gapFailed: true, counterexample: 'A4/wget {"kind":"shell"}', numShrinks: 11, caught: true });
    expect(n.textContent).toContain('PASS');
    expect(n.textContent).toContain('FAILED, as it should');
    expect(n.textContent).toContain('A4/wget');
    expect(n.textContent).toContain('GAP CAUGHT');
    expect(renderPlantedGap(null).textContent).toContain('not generated');
  });
});
