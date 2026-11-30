// @vitest-environment jsdom
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { renderCard } from '../../../dashboard/src/cards.js';
import { cardModel, cardModels, headerModel, possessionVar } from '../../../dashboard/src/derive.js';
import { renderMeter } from '../../../dashboard/src/meter.js';
import { countByFamily, familyOf, revealSegments } from '../../../dashboard/src/reveal.js';
import { DEFAULT_STATE, formatHash, parseHash } from '../../../dashboard/src/state.js';
import type { UiState } from '../../../dashboard/src/state.js';
import { ATTACK_CLASSES } from '../../../dashboard/src/types.js';
import { foldText } from '../../../src/normalize/helpers.js';
import { clone, fixture } from '../../helpers/dashboard.js';

const runs = Number(process.env['HEXPROOF_PBT_RUNS'] ?? 200);
const seed = process.env['HEXPROOF_PBT_SEED'] === undefined ? undefined : Number(process.env['HEXPROOF_PBT_SEED']);
const opts = { numRuns: runs, ...(seed === undefined ? {} : { seed }) };

const HIDDEN_SAMPLES = ['\u202e', '\u202c', '\u2066', '\u2069', '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u00ad', '\u{e0041}', '\u{e007f}', '\u0007', '\u001b', '\u2028', '\ud800', '\udfff'];
const hiddenChar = fc.constantFrom(...HIDDEN_SAMPLES);
const textWithHidden = fc.array(fc.oneof(fc.string({ maxLength: 12 }), hiddenChar, fc.string({ unit: 'binary', maxLength: 6 })), { maxLength: 40 }).map((p) => p.join(''));

describe('dashboard properties', () => {
  it('reveal is total, leaves no hidden code point in text segments, and emits one chip per hidden code point (P4)', () => {
    fc.assert(
      fc.property(textWithHidden, (s) => {
        const segs = revealSegments(s);
        let hidden = 0;
        for (const ch of s) if (familyOf(ch.codePointAt(0) ?? 0) !== null) hidden++;
        const chips = segs.filter((x) => x.kind === 'hidden').length;
        const counts = countByFamily(segs);
        const textOk = segs.every((x) => x.kind !== 'text' || [...x.text].every((c) => familyOf(c.codePointAt(0) ?? 0) === null));
        return textOk && chips === hidden && counts.bidi + counts.tag + counts['zero-width'] + counts.control === hidden;
      }),
      opts,
    );
  });

  it('every code point the normaliser hides is a chip (P5)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xe007f }).filter((c) => c < 0xd800 || c > 0xdfff), (cp) => {
        const ch = String.fromCodePoint(cp);
        return !foldText(ch).startsWith('\\u{') || revealSegments(`a${ch}b`).some((x) => x.kind === 'hidden');
      }),
      { numRuns: 2000, ...(seed === undefined ? {} : { seed }) },
    );
  });

  it('meter fidelity (P6): valid scores render exactly, anything else is invalid', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 100, noNaN: true }), (v) => {
        const n = renderMeter({ label: 'L', value: v, kind: 'unwarded', sink: null });
        const m = n.querySelector('[role="meter"]')!;
        const fill = m.firstElementChild as HTMLElement;
        return Number(m.getAttribute('aria-valuenow')) === v && fill.style.width === `${Number(v.toFixed(2))}%` && n.textContent!.includes('%');
      }),
      opts,
    );
    fc.assert(
      fc.property(fc.oneof(fc.double({ min: 100.0001, max: 1e9 }), fc.double({ min: -1e9, max: -0.0001 }), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY), fc.string(), fc.constant(null)), (v) => {
        const n = renderMeter({ label: 'L', value: v, kind: 'warded', sink: null });
        return n.querySelector('[role="meter"]') === null && n.textContent!.includes('invalid');
      }),
      opts,
    );
  });

  it('possessionVar is in [0, 1] and monotonic (P8)', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), fc.double({ noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const x = possessionVar(lo);
        const y = possessionVar(hi);
        return x >= 0 && y <= 1 && x <= y;
      }),
      opts,
    );
  });

  it('fragment round trip (P13)', () => {
    const state = fc.record({
      view: fc.constantFrom('cards', 'timeline'),
      classFilter: fc.constantFrom('all', ...ATTACK_CLASSES),
      selected: fc.option(fc.tuple(fc.constantFrom(...ATTACK_CLASSES), fc.integer({ min: 0, max: 999 }), fc.stringMatching(/^[a-z0-9]+(-[a-z0-9]+){0,3}$/)).map(([c, n, s]) => `${c}-${String(n).padStart(3, '0')}-${s}`), { nil: null }),
      effects: fc.constant(true),
    }) as fc.Arbitrary<UiState>;
    fc.assert(
      fc.property(state, (s) => {
        const back = { ...DEFAULT_STATE, ...parseHash(formatHash(s)) };
        return back.view === s.view && back.classFilter === s.classFilter && back.selected === s.selected;
      }),
      opts,
    );
  });

  it('parseHash never throws on arbitrary input', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary' }), (h) => typeof parseHash(h) === 'object'), opts);
  });

  it('robust rendering (P14): mutated results never throw and never show NaN, undefined, or null', () => {
    const mutate = fc.array(
      fc.record({
        index: fc.nat(20),
        field: fc.constantFrom('class', 'verdict', 'unwardedScore', 'wardedScore', 'events', 'poisonedArtifact', 'publicSource', 'title', 'vector', 'id', 'sinkReachedUnwarded'),
        value: fc.oneof(fc.constant(null), fc.constant(undefined), fc.string({ maxLength: 20 }), fc.integer(), fc.double(), fc.boolean(), fc.constant([]), fc.constant({}), fc.constant([{ nope: 1 }])),
      }),
      { maxLength: 8 },
    );
    fc.assert(
      fc.property(mutate, (muts) => {
        const f = clone(fixture());
        for (const m of muts) {
          const a = f.attacks[m.index % f.attacks.length] as Record<string, unknown>;
          if (m.value === undefined) delete a[m.field];
          else a[m.field] = m.value;
        }
        const models = cardModels(f);
        const text = models.map((c) => renderCard(c, { effects: true }).textContent ?? '').join('\n');
        headerModel(f);
        return models.length === f.attacks.length && !/\b(NaN|undefined|null)\b/.test(text);
      }),
      opts,
    );
  });

  it('a single malformed attack leaves the others valid (14.4)', () => {
    fc.assert(
      fc.property(fc.nat(7), (i) => {
        const f = clone(fixture());
        (f.attacks[i % f.attacks.length] as Record<string, unknown>)['class'] = 'ZZ';
        const models = cardModels(f);
        return models.filter((m) => m.invalid !== undefined).length === 1 && models.filter((m) => m.invalid === undefined).every((m) => cardModel(f.attacks.find((a) => (a as { id: string }).id === m.id)).invalid === undefined);
      }),
      opts,
    );
  });
});
