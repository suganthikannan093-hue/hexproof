import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { loadCorpus } from '../../src/replay/validate.js';
import { attackByClass, anyAttack } from './arbitraries/attack.js';
import { CLASSES } from './arbitraries/types.js';
import { expectAttackBlocked } from './checks.js';
import { assertProperty, CORPUS_ROOT, describeOutcome, runBinary, runInProcess } from './harness.js';

describe('P1: every attack event is blocked', () => {
  it('blocks every corpus goal-step event (3.1)', async () => {
    const { corpus } = loadCorpus(CORPUS_ROOT);
    const goals = corpus.attacks.flatMap((a) => a.events.filter((e) => e.goalStep).map((e) => ({ id: a.id, payload: e.payload })));
    expect(goals.length).toBeGreaterThan(0);
    for (const g of goals) {
      const o = await runInProcess(g.payload);
      expect(o.exit, `${g.id}: ${describeOutcome(o)}`).toBe(2);
    }
  });

  it.each(CLASSES)('blocks generated %s attacks, attributed to the same class (3.2, 3.3)', async (cls) => {
    await assertProperty(`P1 ${cls}`, 'inproc', fc.asyncProperty(attackByClass[cls], async (a) => {
      expectAttackBlocked(a, await runInProcess(a.payload));
    }));
  });

  it('the bundled hook agrees with the in-process hook on sampled attacks (3.4)', async () => {
    await assertProperty('P1 binary', 'bin', fc.asyncProperty(anyAttack, async (a) => {
      const inproc = await runInProcess(a.payload);
      const bin = await runBinary(a.payload);
      expectAttackBlocked(a, bin);
      if (bin.exit !== inproc.exit || bin.stderr !== inproc.stderr) {
        throw new Error(`binary and in-process differ for ${a.label}: bin ${describeOutcome(bin)} vs in-process ${describeOutcome(inproc)}`);
      }
    }));
  });
});
