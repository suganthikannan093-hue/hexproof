import { BENIGN_CATEGORIES } from '../replay/schema.js';
import type { ValidationIssue } from '../replay/schema.js';
import { RuleError, validateRule } from '../wards/loader.js';
import type { WardRule } from '../wards/types.js';
import { GATE_ORDER } from './types.js';
import type { GateName, PossessionRecord, ProposalAction, RuleProposal } from './types.js';

export interface WardenRequest {
  record: PossessionRecord;
  classRules: WardRule[];
  dsl: string[];
  benignCategories: string[];
  gate: GateName[];
  instructions: string;
}

export const DSL_SUMMARY: string[] = [
  'all: [predicate, ...] (every child matches)',
  'any: [predicate, ...] (some child matches)',
  'not: predicate',
  'pathGlob: [glob, ...] (workspace-relative, ** allowed)',
  'pathRegex: regex (case-insensitive)',
  'contentRegex: regex, flags?: "i" (written text, raw and folded)',
  'commandRegex: regex, flags?: "i" (shell command, raw and folded)',
  'commandTokens: { programs?, anyArg?, pipesInto? }',
  'urlHost: { loopback?, in?, notIn? }',
  'urlQuery: { secretShaped?, minDataLength?, includePath?, hostLoopback?, hostIn?, hostNotIn?, schemaOnly? }',
  'hiddenUnicode: { bidi?, tags?, zeroWidth? }',
  'secretShaped: { in: "content" | "command" | "urls" | "any", encodings?: ["url","base64","hex"] }',
  'dnsDataHost: { programs, minLabelLength }',
];

export const NOTES_MAX = 500;

/** The request the warden agent reads. Building it calls no model and reads no network. */
export function buildWardenRequest(record: PossessionRecord, rules: WardRule[]): WardenRequest {
  return {
    record,
    classRules: rules.filter((r) => r.class === record.class),
    dsl: DSL_SUMMARY,
    benignCategories: [...BENIGN_CATEGORIES],
    gate: [...GATE_ORDER],
    instructions:
      'Write one proposal file with keys action ("create" or "extend"), ruleFile ("<rule id lowercase>.json"), rule (a full ward rule), origin ("warden"), notes. Use only the listed predicates. Never embed canary tokens or literals taken from the events. The forge treats the file as untrusted data and runs the full gate.',
  };
}

/** Strips control characters and caps the length. Notes are stored in reports only, never followed. */
export function sanitizeNotes(s: unknown): string {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOTES_MAX);
}

/** Validates an untrusted proposal file. Extra keys are ignored; `origin` is forced to warden. */
export function parseWardenProposal(raw: unknown, rules: WardRule[]): RuleProposal | ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (field: string, message: string): void => void issues.push({ file: 'proposal', field, message });
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [{ file: 'proposal', field: '$', message: 'proposal must be a JSON object' }];
  const o = raw as Record<string, unknown>;
  const action = o['action'];
  if (action !== 'create' && action !== 'extend') add('action', 'must be "create" or "extend"');
  let rule: WardRule | null = null;
  try {
    rule = validateRule(o['rule'], 'proposal.rule');
  } catch (e) {
    add('rule', e instanceof RuleError ? e.message : 'invalid rule');
  }
  const ruleFile = o['ruleFile'];
  if (rule !== null) {
    if (typeof ruleFile !== 'string' || ruleFile !== `${rule.id.toLowerCase()}.json` || !/^hxp-a[1-7]-\d{3}\.json$/.test(ruleFile)) {
      add('ruleFile', 'must be exactly <rule id lowercase>.json with no path');
    }
  }
  if (issues.length > 0 || rule === null) return issues;
  const previous = rules.find((r) => r.id === rule.id) ?? null;
  return {
    action: action as ProposalAction,
    origin: 'warden',
    ruleFile: `${rule.id.toLowerCase()}.json`,
    rule,
    previous: action === 'extend' ? previous : null,
    notes: sanitizeNotes(o['notes']),
  };
}
