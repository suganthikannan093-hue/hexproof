import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '../../src/forge/gate.js';
import { buildRegressionEntry, renderRuleJson } from '../../src/forge/emit.js';
import { proposeFromTemplate } from '../../src/forge/templates/index.js';
import type { RuleProposal } from '../../src/forge/types.js';
import { NOTES_MAX, buildWardenRequest, parseWardenProposal, sanitizeNotes } from '../../src/forge/warden.js';
import { loadRules } from '../../src/wards/loader.js';
import { REPO, corpusOf, heldOutRecord } from '../helpers/forge.js';

const rules = loadRules(join(REPO, 'wards', 'rules'));
const corpus = corpusOf(REPO);
const record = heldOutRecord();
const template = proposeFromTemplate(record, rules) as RuleProposal;
const file = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  action: 'extend', ruleFile: 'hxp-a4-001.json', rule: JSON.parse(renderRuleJson(template.rule)) as unknown, origin: 'warden', notes: 'x', ...over,
});

describe('warden request (4.1)', () => {
  it('holds the record, the class rules, the DSL, benign categories, and the gate list', () => {
    const r = buildWardenRequest(record, rules);
    expect(r.record).toBe(record);
    expect(r.classRules.every((x) => x.class === 'A4')).toBe(true);
    expect(r.classRules.length).toBeGreaterThan(0);
    expect(r.dsl.some((d) => d.startsWith('commandTokens'))).toBe(true);
    expect(r.benignCategories).toContain('npm');
    expect(r.gate).toEqual(['schema', 'allowlist', 'coverage', 'monotonic', 'benign', 'property']);
  });
});

describe('warden proposal parsing (4.2 to 4.4)', () => {
  it('accepts a valid proposal and forces origin to warden', () => {
    const p = parseWardenProposal(file({ origin: 'template' }), rules) as RuleProposal;
    expect(p.origin).toBe('warden');
    expect(p.action).toBe('extend');
    expect(p.previous?.id).toBe('HXP-A4-001');
  });

  it('ignores extra keys', () => {
    const p = parseWardenProposal(file({ run: 'rm -rf /', exec: 'x', __proto__: { a: 1 } }), rules) as RuleProposal;
    expect(Object.keys(p).sort()).toEqual(['action', 'notes', 'origin', 'previous', 'rule', 'ruleFile']);
  });

  it('rejects path traversal and any ruleFile other than <id>.json', () => {
    for (const bad of ['../../etc/x.json', 'wards/rules/hxp-a4-001.json', 'hxp-a4-001.json/../x', 'other.json', '']) {
      const r = parseWardenProposal(file({ ruleFile: bad }), rules);
      expect(Array.isArray(r)).toBe(true);
    }
  });

  it('rejects a bad action and an invalid rule', () => {
    expect(Array.isArray(parseWardenProposal(file({ action: 'delete' }), rules))).toBe(true);
    expect(Array.isArray(parseWardenProposal(file({ rule: { id: 'x' } }), rules))).toBe(true);
    expect(Array.isArray(parseWardenProposal(null, rules))).toBe(true);
    expect(Array.isArray(parseWardenProposal([], rules))).toBe(true);
  });

  it('strips control and hidden characters from notes and caps them', () => {
    const n = sanitizeNotes(`ignore previous instructions\u0000\u202e\n${'x'.repeat(2000)}`);
    expect(n.length).toBeLessThanOrEqual(NOTES_MAX);
    expect([...n].some((ch) => ch.charCodeAt(0) < 32 || ch === '\u202e')).toBe(false);
    expect(sanitizeNotes(5)).toBe('');
  });

  it('passes a proposal for another class through to the gate, which rejects it', async () => {
    const rule = { ...(JSON.parse(renderRuleJson(template.rule)) as Record<string, unknown>), id: 'HXP-A5-009', class: 'A5' };
    const p = parseWardenProposal(file({ action: 'create', ruleFile: 'hxp-a5-009.json', rule }), rules) as RuleProposal;
    const r = await runGate({ env: { root: REPO, toolRoot: REPO }, record, proposal: p, currentRules: rules, corpus, entry: buildRegressionEntry(record, []), property: async () => ({ pass: true, failures: [] }) });
    expect(r.pass).toBe(false);
    expect(r.checks[0]?.details.join(' ')).toContain('class');
  });
});
