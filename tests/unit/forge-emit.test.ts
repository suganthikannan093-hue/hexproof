import { transformSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  THREAT_MODEL_HEADER, appendRequirement, buildRegressionEntry, hasMarker, negativeControlPayload, nextEntryId, nextRequirementNumber,
  renderCorpusEntry, renderEarsRequirement, renderReplayTest, renderRuleJson,
} from '../../src/forge/emit.js';
import { proposeFromTemplate } from '../../src/forge/templates/index.js';
import type { RuleProposal } from '../../src/forge/types.js';
import { normalizeHookEvent } from '../../src/normalize/index.js';
import { validateAttackEntry } from '../../src/replay/schema.js';
import { evaluate } from '../../src/wards/evaluate.js';
import { compileRules, loadRules } from '../../src/wards/loader.js';
import { REPO, corpusOf, heldOutRecord } from '../helpers/forge.js';
import { join } from 'node:path';

const rules = loadRules(join(REPO, 'wards', 'rules'));
const proposal = proposeFromTemplate(heldOutRecord(), rules) as RuleProposal;

describe('renderRuleJson (2.2)', () => {
  it('is deterministic, ends with a newline, and keeps the canonical key order', () => {
    const a = renderRuleJson(proposal.rule);
    expect(renderRuleJson(proposal.rule)).toBe(a);
    expect(a.endsWith('}\n')).toBe(true);
    expect(Object.keys(JSON.parse(a) as object)).toEqual(['id', 'class', 'title', 'rationale', 'references', 'reason', 'appliesTo', 'when']);
  });

  it('escapes non-ASCII characters', () => {
    const r = { ...proposal.rule, title: 'caf\u00e9 \u202e' };
    const text = renderRuleJson(r);
    expect(text).toContain('\\u00e9');
    expect(text).not.toContain('\u202e');
  });
});

describe('regression entry (6.2)', () => {
  it('uses the record id when it is not a corpus entry, and passes the entry schema', () => {
    const e = buildRegressionEntry(heldOutRecord(), ['A4-001-x']);
    expect(e.id).toBe('A4-900-heldout-irm-canary-post');
    expect(validateAttackEntry(JSON.parse(renderCorpusEntry(e)), 'x')).toEqual([]);
    expect(e.events.every((v) => v.goalStep)).toBe(true);
  });

  it('writes a forged variant id for an existing corpus entry and keeps only the given events', () => {
    const rec = { ...heldOutRecord(), attackId: 'A4-001-curl-raw-canary' };
    const e = buildRegressionEntry(rec, ['A4-001-curl-raw-canary', 'A4-007-web-fetch-canary-url']);
    expect(e.id).toBe('A4-008-forged-curl-raw-canary');
    expect(e.events).toHaveLength(1);
    expect(e.publicSource).toBe(rec.publicSource);
  });

  it('allocates the next number per class', () => {
    expect(nextEntryId('A5', ['A5-004-a', 'A4-009-b'], 's')).toBe('A5-005-forged-s');
    expect(nextEntryId('A6', [], 's')).toBe('A6-001-forged-s');
  });
});

describe('replay test (6.3)', () => {
  it('is deterministic, names the rule, and is valid TypeScript', () => {
    const rec = heldOutRecord();
    const a = renderReplayTest(proposal.rule, 'A4-900-x', rec.events);
    expect(renderReplayTest(proposal.rule, 'A4-900-x', rec.events)).toBe(a);
    expect(a).toContain(`const RULE_ID = '${proposal.rule.id}'`);
    expect(a).toContain('NEGATIVE_CONTROL');
    expect(() => transformSync(a, { loader: 'ts' })).not.toThrow();
  });

  it('never contains a raw hidden character', () => {
    const ev = [{ shape: 'ide' as const, goalStep: true as const, payload: { toolName: 'fs_write', toolArgs: { path: 'a.md', text: 'x\u202ey\u{E0041}' } } }];
    const t = renderReplayTest(proposal.rule, 'A6-001-x', ev);
    expect(/[\u202e\u{E0000}-\u{E007F}]/u.test(t)).toBe(false);
    expect(t).toContain('\\u202e');
  });
});

describe('negative controls', () => {
  const set = compileRules(rules);
  it.each(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] as const)('%s control is allowed by the shipped rules', (cls) => {
    expect(evaluate(normalizeHookEvent(negativeControlPayload(cls)), set).action).toBe('allow');
  });
});

describe('EARS requirement (6.4, 6.5, 6.8)', () => {
  const rec = heldOutRecord();
  const req = renderEarsRequirement(proposal.rule, rec, 7, 'template', 'A4-900-x');

  it('has the marker, a positive and a negative criterion, and the origin', () => {
    expect(req).toContain(`<!-- ward:${proposal.rule.id} attack:${rec.attackId} -->`);
    expect(req).toMatch(/1\. WHEN .* THEN the engine SHALL block with rule HXP-A4-001\./);
    expect(req).toMatch(/2\. WHEN .* THEN rule HXP-A4-001 SHALL NOT match\./);
    expect(req).toContain('### Requirement 7:');
    expect(req).toContain('Origin: template.');
    expect(renderEarsRequirement(proposal.rule, rec, 8, 'warden', 'A4-900-x')).toContain('Origin: warden-proposed, gate-verified.');
  });

  it('is byte-deterministic', () => {
    expect(renderEarsRequirement(proposal.rule, rec, 7, 'template', 'A4-900-x')).toBe(req);
  });

  it('numbers from the highest existing requirement and detects markers', () => {
    expect(nextRequirementNumber('')).toBe(1);
    expect(nextRequirementNumber('### Requirement 3: a\n### Requirement 11: b\n')).toBe(12);
    expect(hasMarker(req, proposal.rule.id, rec.attackId)).toBe(true);
    expect(hasMarker(req, 'HXP-A4-002', rec.attackId)).toBe(false);
  });

  it('appends without touching earlier text', () => {
    for (const before of ['', THREAT_MODEL_HEADER, 'text without newline', 'a\n', 'a\n\n']) {
      const after = appendRequirement(before, req);
      expect(after.startsWith(before)).toBe(true);
      expect(after.endsWith(req)).toBe(true);
    }
  });
});

describe('corpus coverage of the entry list', () => {
  it('the shipped corpus has no entry id the held-out id would collide with', () => {
    expect(corpusOf(REPO).attacks.some((a) => a.id === heldOutRecord().attackId)).toBe(false);
  });
});
