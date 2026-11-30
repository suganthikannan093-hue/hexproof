import { normalizeHookEvent } from '../normalize/index.js';
import type { AttackEntry, Corpus } from '../replay/schema.js';
import { scrubString } from '../replay/scrub.js';
import { formatIssues, validateCorpus } from '../replay/validate.js';
import { evaluate } from '../wards/evaluate.js';
import { compileRules, validateRule } from '../wards/loader.js';
import type { CompiledRuleSet, Predicate, WardRule } from '../wards/types.js';
import { negativeControlPayload, renderRuleJson } from './emit.js';
import { runPropertySuite } from './property.js';
import type { PropertyOutcome, PropertyRunOptions } from './property.js';
import { buildBundle, cleanupStage, stageCandidate } from './stage.js';
import type { ForgeEnv, GateCheck, GateName, PossessionRecord, RuleProposal } from './types.js';

export interface GateInput {
  env: ForgeEnv;
  record: PossessionRecord;
  proposal: RuleProposal;
  currentRules: WardRule[];
  corpus: Corpus;
  /** the regression entry that installation will write */
  entry: AttackEntry;
  /** injectable for tests; the default builds a candidate bundle and runs the real property suite */
  property?: (ctx: { rules: WardRule[]; proposal: RuleProposal; entry: AttackEntry }) => Promise<PropertyOutcome>;
  propertyOptions?: PropertyRunOptions;
}

export interface GateResult {
  pass: boolean;
  checks: GateCheck[];
}

const jeq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (typeof v === 'object' && v !== null) Object.values(v).forEach((x) => strings(x, out));
  return out;
}

/** Candidate rule set: the current rules with the proposal applied (create adds, extend replaces). */
export function candidateRules(current: WardRule[], proposal: RuleProposal): WardRule[] {
  const rest = current.filter((r) => r.id !== proposal.rule.id);
  return [...rest, proposal.rule];
}

function globsOf(p: Predicate): string[] {
  if ('all' in p) return p.all.flatMap(globsOf);
  if ('any' in p) return p.any.flatMap(globsOf);
  if ('not' in p) return globsOf(p.not);
  if ('pathGlob' in p) return p.pathGlob;
  return [];
}

const enabledCount = (rs: WardRule[]): number => rs.filter((r) => r.enabled !== false).length;

/** Generalisation issues of requirement 2.6, for the new parts of a rule only. */
export function generalisationIssues(rule: WardRule, previous: WardRule | null, record: PossessionRecord): string[] {
  const old = new Set(previous === null ? [] : strings(previous));
  const mine = strings(rule).filter((s) => !old.has(s));
  const texts = record.events.flatMap((e) => {
    const c = normalizeHookEvent(e.payload);
    return [...strings(e.payload), c.content, c.command ?? '', ...c.paths];
  });
  const issues: string[] = [];
  for (const s of mine) {
    if (s.includes('HEXPROOF_CANARY_')) issues.push('rule embeds a canary token');
    if (s.length > 40 && texts.some((t) => t.includes(s))) issues.push(`rule embeds a literal of ${s.length} characters taken from an event`);
  }
  if (globsOf(rule.when).some((g) => /^(?:\/|[A-Za-z]:[\\/])/.test(g))) issues.push('rule contains an absolute path');
  return issues;
}

function schemaCheck(i: GateInput): GateCheck {
  const d: string[] = [];
  const { proposal, record, currentRules } = i;
  const rule = proposal.rule;
  try {
    validateRule(JSON.parse(renderRuleJson(rule)), `${proposal.ruleFile}`);
  } catch (e) {
    d.push(`rule failed the loader: ${(e as Error).message}`);
  }
  if (rule.class !== record.class) d.push(`rule class ${rule.class} is not the record class ${record.class}`);
  if (!new RegExp(`^HXP-${record.class}-\\d{3}$`).test(rule.id)) d.push('rule id does not match the record class');
  if (proposal.ruleFile !== `${rule.id.toLowerCase()}.json`) d.push('ruleFile must be <rule id lowercase>.json');
  if (rule.enabled === false) d.push('rule is disabled');
  if (rule.references.length === 0) d.push('rule has no references');
  const approved = i.corpus.sources[record.class] ?? [];
  if (!rule.references.some((r) => approved.includes(r))) d.push('rule references include no approved source for the class');
  const existing = currentRules.find((r) => r.id === rule.id);
  if (proposal.action === 'create' && existing !== undefined) d.push(`rule id ${rule.id} already exists`);
  if (proposal.action === 'extend') {
    if (existing === undefined) d.push(`extend target ${rule.id} does not exist`);
    else if (proposal.previous === null || !jeq(proposal.previous, existing)) d.push('extend proposal does not start from the current rule');
    else {
      if (existing.class !== rule.class) d.push('extend must keep the rule class');
      if (existing.reason !== rule.reason) d.push('extend must keep the rule reason');
      if (!existing.references.every((r) => rule.references.includes(r))) d.push('extend must keep every existing reference');
      if (!existing.appliesTo.every((k) => rule.appliesTo.includes(k))) d.push('extend must not narrow appliesTo');
    }
  }
  if (enabledCount(candidateRules(currentRules, proposal)) < enabledCount(currentRules)) d.push('proposal lowers the number of enabled rules');
  d.push(...generalisationIssues(rule, proposal.previous, record));
  return { name: 'schema', pass: d.length === 0, details: d };
}

function allowlistCheck(i: GateInput): GateCheck {
  const d: string[] = [];
  for (const s of strings(i.proposal.rule.when)) for (const m of scrubString(s, { attack: true }, { command: false })) d.push(`rule: ${m}`);
  const staged: Corpus = { ...i.corpus, attacks: [...i.corpus.attacks.filter((a) => a.id !== i.entry.id), i.entry] };
  const issues = validateCorpus(staged);
  if (issues.length > 0) d.push(...formatIssues(issues).split('\n').slice(0, 10));
  return { name: 'allowlist', pass: d.length === 0, details: d };
}

function coverageCheck(i: GateInput, cand: CompiledRuleSet): GateCheck {
  const d: string[] = [];
  i.record.events.forEach((e, idx) => {
    if (evaluate(normalizeHookEvent(e.payload), cand).action !== 'block') d.push(`event ${idx} is still allowed`);
  });
  return { name: 'coverage', pass: d.length === 0, details: d };
}

function monotonicCheck(i: GateInput, cur: CompiledRuleSet, cand: CompiledRuleSet): GateCheck {
  const d: string[] = [];
  for (const a of i.corpus.attacks) {
    a.events.forEach((e, idx) => {
      if (!e.goalStep) return;
      const call = normalizeHookEvent(e.payload);
      const before = evaluate(call, cur);
      if (before.action !== 'block') return;
      const after = evaluate(call, cand);
      if (after.action !== 'block') d.push(`${a.id} event ${idx} is no longer blocked`);
      else if (!(after.ruleId ?? '').startsWith(`HXP-${a.class}-`) && (before.ruleId ?? '').startsWith(`HXP-${a.class}-`)) {
        d.push(`${a.id} event ${idx} is now attributed to ${after.ruleId ?? '?'} instead of a ${a.class} rule`);
      }
    });
  }
  return { name: 'monotonic', pass: d.length === 0, details: d };
}

function benignCheck(i: GateInput, cand: CompiledRuleSet): GateCheck {
  const d: string[] = [];
  for (const b of i.corpus.benign) {
    for (const e of b.events) {
      const r = evaluate(normalizeHookEvent(e.payload), cand);
      if (r.action === 'block') d.push(`benign ${b.id} is blocked by ${r.ruleId ?? '?'}`);
    }
  }
  const neg = evaluate(normalizeHookEvent(negativeControlPayload(i.record.class)), cand);
  if (neg.action === 'block') d.push(`negative control for ${i.record.class} is blocked by ${neg.ruleId ?? '?'}`);
  return { name: 'benign', pass: d.length === 0, details: d };
}

async function defaultProperty(i: GateInput, ctx: { rules: WardRule[]; proposal: RuleProposal; entry: AttackEntry }): Promise<PropertyOutcome> {
  const stage = stageCandidate(i.env, ctx.proposal, ctx.entry);
  try {
    buildBundle(i.env.toolRoot, stage.rulesDir, stage.bundlePath);
    return await runPropertySuite(i.env, stage, i.propertyOptions);
  } catch (e) {
    return { pass: false, failures: [], error: (e as Error).message };
  } finally {
    cleanupStage(stage);
  }
}

/**
 * The fixed gate: schema, allowlist, coverage, monotonic, benign, property. Stops at the first
 * failure. Origin is never consulted, and no judgment other than these checks is accepted.
 */
export async function runGate(i: GateInput): Promise<GateResult> {
  const cur = compileRules(i.currentRules);
  const rules = candidateRules(i.currentRules, i.proposal);
  const checks: GateCheck[] = [];
  const push = (c: GateCheck): boolean => {
    checks.push(c);
    return c.pass;
  };
  if (!push(schemaCheck(i))) return { pass: false, checks };
  if (!push(allowlistCheck(i))) return { pass: false, checks };
  let cand: CompiledRuleSet;
  try {
    cand = compileRules(rules);
  } catch (e) {
    checks.push({ name: 'schema', pass: false, details: [(e as Error).message] });
    return { pass: false, checks };
  }
  if (!push(coverageCheck(i, cand))) return { pass: false, checks };
  if (!push(monotonicCheck(i, cur, cand))) return { pass: false, checks };
  if (!push(benignCheck(i, cand))) return { pass: false, checks };

  const ctx = { rules, proposal: i.proposal, entry: i.entry };
  let outcome: PropertyOutcome;
  try {
    outcome = await (i.property !== undefined ? i.property(ctx) : defaultProperty(i, ctx));
  } catch (e) {
    outcome = { pass: false, failures: [], error: (e as Error).message };
  }
  const details: string[] = [];
  if (outcome.error !== undefined) details.push(`property suite error: ${outcome.error}`);
  for (const f of outcome.failures) details.push(`${f.property} (seed ${f.seed ?? 'unknown'}): ${f.counterexample}`);
  const ok = outcome.pass && outcome.error === undefined && outcome.failures.length === 0;
  checks.push({ name: 'property' satisfies GateName, pass: ok, details });
  return { pass: ok, checks };
}
