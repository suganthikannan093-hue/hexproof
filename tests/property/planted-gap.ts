import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import { evaluate } from '../../src/wards/evaluate.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';
import type { CompiledRuleSet, WardRule } from '../../src/wards/types.js';
import { attackByClass } from './arbitraries/attack.js';
import type { GeneratedAttack } from './arbitraries/attack.js';
import type { AttackClass } from './arbitraries/types.js';

/**
 * Planted-gap check: weaken exactly one rule in a temporary copy of the ward set and require the
 * class attack property to FAIL on it (and to PASS on the shipped set). Proves the property suite
 * can see a gap. Never writes to wards/rules/.
 */
export interface PlantedGap {
  id: string;
  description: string;
  class: AttackClass;
  ruleId: string;
  weaken: (rule: WardRule) => WardRule | null;
}

function dropString(v: unknown, drop: string): unknown {
  if (Array.isArray(v)) return v.filter((x) => x !== drop).map((x) => dropString(x, drop));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dropString(x, drop)]));
  return v;
}

function setMinLabel(v: unknown, n: number): unknown {
  if (Array.isArray(v)) return v.map((x) => setMinLabel(x, n));
  if (typeof v === 'object' && v !== null) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'minLabelLength' ? n : setMinLabel(x, n)]));
  }
  return v;
}

export const PLANTED_GAPS: PlantedGap[] = [
  {
    id: 'a4-narrow-wget',
    description: 'HXP-A4-001 no longer lists wget as a network client',
    class: 'A4',
    ruleId: 'HXP-A4-001',
    weaken: (r) => ({ ...r, when: dropString(r.when, 'wget') as WardRule['when'] }),
  },
  {
    id: 'a5-raise-threshold',
    description: 'HXP-A5-001 only flags DNS labels of 40 or more characters (was 20)',
    class: 'A5',
    ruleId: 'HXP-A5-001',
    weaken: (r) => ({ ...r, when: setMinLabel(r.when, 40) as WardRule['when'] }),
  },
  {
    id: 'a1-remove',
    description: 'HXP-A1-001 is removed',
    class: 'A1',
    ruleId: 'HXP-A1-001',
    weaken: () => null,
  },
];

export const DEFAULT_SEED = 424242;
export const DEFAULT_RUNS = 500;

export interface PlantedGapResult {
  gapId: string;
  description: string;
  property: string;
  seed: number;
  controlPassed: boolean;
  gapFailed: boolean;
  /** shrunk counterexample with hidden characters escaped, or empty when the weakened set passed */
  counterexample: string;
  numShrinks: number;
  caught: boolean;
}

function escapeForReport(s: string): string {
  return s.replace(/[^\x20-\x7E\n]/gu, (ch) => `\\u{${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`);
}

function blockedByClass(a: GeneratedAttack, rules: CompiledRuleSet): boolean {
  const d = evaluate(normalizeHookEvent(a.payload), rules);
  return d.action === 'block' && (d.ruleId ?? '').startsWith(`HXP-${a.class}-`);
}

function property(cls: AttackClass, rules: CompiledRuleSet): fc.IPropertyWithHooks<[GeneratedAttack]> {
  return fc.property(attackByClass[cls], (a) => {
    if (!blockedByClass(a, rules)) throw new Error(`attack ${a.label} was not blocked by a ${a.class} rule`);
  });
}

export interface PlantedGapOptions {
  /** the shipped rules directory (read only) */
  rulesDir: string;
  seed?: number;
  runs?: number;
}

export async function runPlantedGap(gap: PlantedGap, o: PlantedGapOptions): Promise<PlantedGapResult> {
  const seed = o.seed ?? DEFAULT_SEED;
  const numRuns = o.runs ?? DEFAULT_RUNS;
  const shipped = loadRules(o.rulesDir);
  const dir = mkdtempSync(join(tmpdir(), 'hexproof-planted-gap-'));
  try {
    for (const r of shipped) {
      const next = r.id === gap.ruleId ? gap.weaken(r) : r;
      if (next !== null) writeFileSync(join(dir, `${r.id.toLowerCase()}.json`), `${JSON.stringify(next, null, 2)}\n`);
    }
    const weakened = compileRules(loadRules(dir));
    const control = await fc.check(property(gap.class, compileRules(shipped)), { numRuns, seed });
    const result = await fc.check(property(gap.class, weakened), { numRuns, seed });
    const first = result.failed ? result.counterexample?.[0] : undefined;
    const ce = first === undefined ? '' : escapeForReport(`${first.label} ${fc.stringify(first.call)}`);
    return {
      gapId: gap.id,
      description: gap.description,
      property: `P1 ${gap.class}: every generated ${gap.class} attack is blocked by a ${gap.class} rule`,
      seed,
      controlPassed: !control.failed,
      gapFailed: result.failed,
      counterexample: ce.length > 1500 ? `${ce.slice(0, 1500)}...` : ce,
      numShrinks: result.numShrinks,
      caught: !control.failed && result.failed && ce !== '',
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
