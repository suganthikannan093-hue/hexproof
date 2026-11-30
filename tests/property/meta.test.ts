import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import { loadCorpus } from '../../src/replay/validate.js';
import { evaluate } from '../../src/wards/evaluate.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';
import { attackByClass } from './arbitraries/attack.js';
import { expectAttackBlocked } from './checks.js';
import { CORPUS_ROOT, RULES_DIR, loadRuleSet, runInProcess } from './harness.js';

const rules = loadRules(RULES_DIR).filter((r) => r.enabled !== false);
const full = loadRuleSet();

/** Rule ids that block at least one generated attack of the rule's class (fixed seed, independent of the env seed). */
function attributedByArbitrary(): Set<string> {
  const ids = new Set<string>();
  for (const cls of new Set(rules.map((r) => r.class))) {
    for (const a of fc.sample(attackByClass[cls], { numRuns: 1500, seed: 4242 })) {
      const id = evaluate(normalizeHookEvent(a.payload), full).ruleId;
      if (id !== null) ids.add(id);
    }
  }
  return ids;
}

function attributedByCorpus(): Set<string> {
  const { corpus } = loadCorpus(CORPUS_ROOT);
  const ids = new Set<string>();
  for (const a of corpus.attacks) {
    for (const e of a.events.filter((x) => x.goalStep)) {
      const id = evaluate(normalizeHookEvent(e.payload), full).ruleId;
      if (id !== null) ids.add(id);
    }
  }
  return ids;
}

const byArb = attributedByArbitrary();
const byCorpus = attributedByCorpus();

describe('meta: rule inventory (9.2)', () => {
  it.each(rules.map((r) => [r.id, r.class] as const))('%s is exercised by a corpus attack or an attack arbitrary', (id) => {
    expect(byArb.has(id) || byCorpus.has(id), `no corpus attack or generated attack is blocked by ${id}`).toBe(true);
  });
});

describe('meta: properties can fail (9.3)', () => {
  it.each(rules.filter((r) => byArb.has(r.id)).map((r) => [r.id, r.class] as const))(
    'removing %s makes the class attack property fail',
    async (id, cls) => {
      const mutated = compileRules(rules.filter((r) => r.id !== id));
      const result = await fc.check(
        fc.asyncProperty(attackByClass[cls], async (a) => {
          expectAttackBlocked(a, await runInProcess(a.payload, { rules: mutated }));
        }),
        { numRuns: 400, seed: 20241 },
      );
      expect(result.failed, `P1 ${cls} still passed with ${id} removed`).toBe(true);
    },
  );
});
