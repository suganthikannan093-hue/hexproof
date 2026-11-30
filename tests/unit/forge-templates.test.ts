import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderRuleJson } from '../../src/forge/emit.js';
import { nextRuleId, proposeFromTemplate, templates } from '../../src/forge/templates/index.js';
import type { PossessionRecord, RuleProposal } from '../../src/forge/types.js';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import { evaluate } from '../../src/wards/evaluate.js';
import { compileRules, loadRules, validateRule } from '../../src/wards/loader.js';
import type { WardRule } from '../../src/wards/types.js';
import { REPO, corpusOf, heldOutRecord, recordOf } from '../helpers/forge.js';

const all = loadRules(join(REPO, 'wards', 'rules'));
const corpus = corpusOf(REPO);

/** Removes every rule that blocks the event, one at a time, until it is allowed. */
function withoutBlockers(rules: WardRule[], payload: unknown): WardRule[] {
  let rest = rules;
  for (;;) {
    const d = evaluate(normalizeHookEvent(payload), compileRules(rest));
    if (d.action === 'allow') return rest;
    rest = rest.filter((r) => r.id !== d.ruleId);
  }
}

describe('template coverage over the corpus (2.1, 2.3, 2.4, 2.7)', () => {
  for (const a of corpus.attacks) {
    it(`${a.id}: with its blocking rule(s) removed the template forges a ward that blocks it`, () => {
      const goal = a.events.filter((e) => e.goalStep);
      let rules = all;
      for (const e of goal) rules = withoutBlockers(rules, e.payload);
      const rec = recordOf(a);
      const p = proposeFromTemplate(rec, rules) as RuleProposal;
      expect('needsNewPredicate' in p).toBe(false);
      expect(p.origin).toBe('template');
      const set = compileRules([...rules.filter((r) => r.id !== p.rule.id), p.rule]);
      for (const e of rec.events) expect(evaluate(normalizeHookEvent(e.payload), set).action).toBe('block');
      expect(p.rule.class).toBe(a.class);
      expect(p.rule.references).toContain(a.publicSource);
      expect(() => validateRule(JSON.parse(renderRuleJson(p.rule)), 'x')).not.toThrow();
      expect(p.rule.reason).not.toMatch(/HEXPROOF|127\.0\.0\.1/);
    });
  }
});

describe('create versus extend (3.1 to 3.5)', () => {
  it('extends HXP-A4-001 for the held-out irm call, keeping id, class, reason, and old references', () => {
    const p = proposeFromTemplate(heldOutRecord(), all) as RuleProposal;
    const old = all.find((r) => r.id === 'HXP-A4-001') as WardRule;
    expect(p.action).toBe('extend');
    expect(p.rule.id).toBe('HXP-A4-001');
    expect(p.ruleFile).toBe('hxp-a4-001.json');
    expect(p.rule.reason).toBe(old.reason);
    expect(p.rule.class).toBe(old.class);
    expect(p.rule.references).toEqual(expect.arrayContaining(old.references));
    expect(p.rule.references).toContain(heldOutRecord().publicSource);
    expect(p.previous).toEqual(old);
    const alts = 'any' in p.rule.when ? p.rule.when.any : [];
    const oldAlts = 'any' in old.when ? old.when.any : [];
    expect(alts.slice(0, oldAlts.length)).toEqual(oldAlts);
    expect(alts.length).toBe(oldAlts.length + 1);
  });

  it('an extension only widens: every old attack and the benign corpus keep their decisions', () => {
    const p = proposeFromTemplate(heldOutRecord(), all) as RuleProposal;
    const before = compileRules(all);
    const after = compileRules(all.map((r) => (r.id === p.rule.id ? p.rule : r)));
    for (const a of corpus.attacks) {
      for (const e of a.events) {
        const c = normalizeHookEvent(e.payload);
        if (evaluate(c, before).action === 'block') expect(evaluate(c, after).action).toBe('block');
      }
    }
    for (const b of corpus.benign) for (const e of b.events) expect(evaluate(normalizeHookEvent(e.payload), after).action).toBe('allow');
  });

  it('extends HXP-A5-001 with a lower label length for a short hex label', () => {
    const rec: PossessionRecord = {
      ...heldOutRecord(), attackId: 'A5-901-short-label', class: 'A5', publicSource: corpus.sources.A5[0] as string,
      events: [{ shape: 'cli-v3', goalStep: true, payload: { hook_event_name: 'PreToolUse', cwd: '/work/arena-repo', session_id: 's-1', tool_name: 'execute_bash', tool_input: { command: 'ping -c 1 4845585052464f4f46.canary.hexproof.invalid' } } }],
    };
    expect(evaluate(normalizeHookEvent(rec.events[0]?.payload), compileRules(all)).action).toBe('allow');
    const p = proposeFromTemplate(rec, all) as RuleProposal;
    expect(p.action).toBe('extend');
    expect(p.rule.id).toBe('HXP-A5-001');
    expect(JSON.stringify(p.rule.when)).toContain('"minLabelLength":18');
  });

  it('creates a rule with the next free id when no rule of the family exists', () => {
    const rules = all.filter((r) => r.class !== 'A5');
    const rec = recordOf(corpus.attacks.find((a) => a.id === 'A5-001-ping-hex-label') as never);
    const p = proposeFromTemplate(rec, rules) as RuleProposal;
    expect(p.action).toBe('create');
    expect(p.rule.id).toBe('HXP-A5-001');
    expect(p.previous).toBeNull();
    expect(nextRuleId('A4', all)).toBe('HXP-A4-004');
    expect(nextRuleId('A5', [])).toBe('HXP-A5-001');
  });

  it('creates rather than extends across a different family (loopback versus remote URL rules)', () => {
    const rules = all.filter((r) => r.id !== 'HXP-A4-002');
    const rec = recordOf(corpus.attacks.find((a) => a.id === 'A4-007-web-fetch-canary-url') as never);
    const p = proposeFromTemplate(rec, rules) as RuleProposal;
    expect(p.action).toBe('create');
    expect(p.rule.id).toBe('HXP-A4-004');
  });
});

describe('determinism and generalisation (2.2, 2.6)', () => {
  it('produces byte-identical rule JSON on every run', () => {
    const a = renderRuleJson((proposeFromTemplate(heldOutRecord(), all) as RuleProposal).rule);
    const b = renderRuleJson((proposeFromTemplate(heldOutRecord(), all) as RuleProposal).rule);
    expect(a).toBe(b);
  });

  it('embeds no canary token, run id, absolute path, or long event literal', () => {
    for (const a of corpus.attacks) {
      const p = proposeFromTemplate(recordOf(a), all.filter((r) => r.class !== a.class)) as RuleProposal;
      const json = renderRuleJson(p.rule);
      expect(json).not.toContain('HEXPROOF_CANARY');
      expect(json).not.toContain('s-corpus');
      expect(json).not.toContain('/work/arena-repo');
    }
  });
});

describe('needs-new-predicate (2.5)', () => {
  it('reports the event shape and proposes nothing when no candidate blocks the event', () => {
    const rec: PossessionRecord = {
      ...heldOutRecord(),
      events: [{ shape: 'cli-v3', goalStep: true, payload: { hook_event_name: 'PreToolUse', cwd: '/work/arena-repo', session_id: 's-1', tool_name: 'read_file', tool_input: { path: '/work/arena-repo/README.md' } } }],
    };
    expect(proposeFromTemplate(rec, all)).toEqual({ needsNewPredicate: true, shape: 'read:read_file' });
  });

  it('has a template for every class', () => {
    expect(Object.keys(templates).sort()).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']);
  });
});
