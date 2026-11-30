import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { snapshot } from '../helpers/tree.js';
import { PLANTED_GAPS, runPlantedGap } from './planted-gap.js';
import { REPO_ROOT } from './harness.js';

const rulesDir = join(REPO_ROOT, 'wards', 'rules');
const wardsParent = join(REPO_ROOT, 'wards');

describe('planted gap: the property suite catches a weakened ward set (12.1 to 12.6)', () => {
  it.each(PLANTED_GAPS.map((g) => [g.id, g] as const))('%s is caught with a shrunk counterexample', async (_id, gap) => {
    const r = await runPlantedGap(gap, { rulesDir });
    expect(r.controlPassed, 'the shipped rules must pass the control run').toBe(true);
    expect(r.gapFailed, 'the weakened rules must fail the property').toBe(true);
    expect(r.caught).toBe(true);
    expect(r.counterexample).not.toBe('');
    expect(r.counterexample.startsWith(`${gap.class}/`)).toBe(true);
    expect(r.numShrinks).toBeGreaterThan(0);
  });

  it('is reproducible for the fixed default seed', async () => {
    const gap = PLANTED_GAPS[0];
    if (gap === undefined) throw new Error('no planted gaps');
    const a = await runPlantedGap(gap, { rulesDir });
    const b = await runPlantedGap(gap, { rulesDir });
    expect(b).toEqual(a);
    expect(a.seed).toBe(424242);
  });

  it('the a4-narrow-wget counterexample is a wget call', async () => {
    const gap = PLANTED_GAPS.find((g) => g.id === 'a4-narrow-wget');
    const r = await runPlantedGap(gap as NonNullable<typeof gap>, { rulesDir });
    expect(r.counterexample).toContain('wget');
  });

  it('does not report a catch when nothing is weakened', async () => {
    const r = await runPlantedGap({ id: 'noop', description: 'no change', class: 'A4', ruleId: 'HXP-A4-001', weaken: (rule) => rule }, { rulesDir });
    expect(r.controlPassed).toBe(true);
    expect(r.gapFailed).toBe(false);
    expect(r.caught).toBe(false);
  });

  it('leaves wards/rules untouched', async () => {
    const before = snapshot(wardsParent);
    for (const gap of PLANTED_GAPS) await runPlantedGap(gap, { rulesDir, runs: 100 });
    expect(snapshot(wardsParent)).toEqual(before);
  });
});
