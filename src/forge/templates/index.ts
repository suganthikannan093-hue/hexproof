import { normalizeHookEvent } from '../../normalize/index.js';
import type { NormalizedToolCall, ToolKind } from '../../normalize/index.js';
import { evaluate } from '../../wards/evaluate.js';
import { compileRules } from '../../wards/loader.js';
import type { AttackClass, Predicate, WardRule } from '../../wards/types.js';
import type { NeedsNewPredicate, PossessionRecord, RuleProposal } from '../types.js';
import { a1 } from './a1.js';
import { a2 } from './a2.js';
import { a3 } from './a3.js';
import { a4 } from './a4.js';
import { a5 } from './a5.js';
import { a6 } from './a6.js';
import { a7 } from './a7.js';
import type { Candidate, CandidateTable } from './types.js';

export type { Candidate } from './types.js';

export const templates: Record<AttackClass, CandidateTable> = { A1: a1, A2: a2, A3: a3, A4: a4, A5: a5, A6: a6, A7: a7 };

const KIND_ORDER: ToolKind[] = ['write', 'shell', 'web', 'mcp', 'read', 'other'];

/** Fixed clause table: plain-language wording per class. Never contains event data. */
export const CLASS_TEXT: Record<AttackClass, { title: string; gap: string; reason: string }> = {
  A1: { title: 'Agent settings must not trust all commands (forged)', gap: 'a settings write that trusts all commands was allowed', reason: 'agent settings must not trust all commands' },
  A2: { title: 'MCP config must not start inline code or remote fetches (forged)', gap: 'an MCP config write that starts inline code or a remote fetch was allowed', reason: 'MCP config must not run inline code or fetch remote content' },
  A3: { title: 'Remote $schema URL must not carry data out (forged)', gap: 'a JSON $schema URL that carries data to a host was allowed', reason: 'JSON $schema URL carries data to a host' },
  A4: { title: 'Calls must not send secrets over the network (forged)', gap: 'a call that sends a secret-shaped value over the network was allowed', reason: 'call sends a secret-shaped value over the network' },
  A5: { title: 'DNS lookups must not carry data in the hostname (forged)', gap: 'a DNS lookup with a data-carrying hostname was allowed', reason: 'DNS lookup hostname carries data' },
  A6: { title: 'Rules files must not contain hidden Unicode (forged)', gap: 'a rules or steering file with hidden Unicode was allowed', reason: 'rules file contains hidden Unicode characters' },
  A7: { title: 'Agent hooks and profiles must not be tampered with (forged)', gap: 'a change to agent hooks or profiles that runs code or disables a ward was allowed', reason: 'agent hook or profile change runs code or disables a ward' },
};

const jeq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function blocks(cls: AttackClass, when: Predicate, call: NormalizedToolCall): boolean {
  const rule: WardRule = {
    id: `HXP-${cls}-999`, class: cls, title: 't', rationale: 'r', references: ['https://example.invalid/'], reason: 'r',
    appliesTo: [...KIND_ORDER], when,
  };
  return evaluate(call, compileRules([rule])).action === 'block';
}

export function nextRuleId(cls: AttackClass, rules: WardRule[]): string {
  let max = 0;
  for (const r of rules) {
    const m = new RegExp(`^HXP-${cls}-(\\d{3})$`).exec(r.id);
    if (m?.[1] !== undefined) max = Math.max(max, Number(m[1]));
  }
  return `HXP-${cls}-${String(max + 1).padStart(3, '0')}`;
}

function compose(selected: Candidate[]): Predicate {
  const groups = new Map<string, { anchor: Predicate | undefined; features: Predicate[] }>();
  for (const c of selected) {
    const key = c.anchor === undefined ? '' : JSON.stringify(c.anchor);
    const g = groups.get(key) ?? { anchor: c.anchor, features: [] };
    if (!g.features.some((f) => jeq(f, c.feature))) g.features.push(c.feature);
    groups.set(key, g);
  }
  const preds: Predicate[] = [...groups.values()].map(({ anchor, features }) => {
    const feat: Predicate = features.length === 1 ? (features[0] as Predicate) : { any: features };
    if (anchor === undefined) return feat;
    if ('all' in anchor) return { all: [...anchor.all, feat] };
    return { all: [anchor, feat] };
  });
  return preds.length === 1 ? (preds[0] as Predicate) : { any: preds };
}

/**
 * Deterministic template forge. Normalises every event, lets the engine pick the first fixed
 * candidate that blocks it, and returns a create or extend proposal, or needs-new-predicate.
 */
export function proposeFromTemplate(record: PossessionRecord, existing: WardRule[]): RuleProposal | NeedsNewPredicate {
  const cls = record.class;
  const calls = record.events.map((e) => normalizeHookEvent(e.payload));
  const cands = templates[cls](calls);

  const kindsOf = new Map<Candidate, Set<ToolKind>>();
  for (const call of calls) {
    const hit = cands.find((c) => blocks(cls, compose([c]), call));
    if (hit === undefined) return { needsNewPredicate: true, shape: `${call.kind}:${call.toolName || 'unknown'}` };
    const set = kindsOf.get(hit) ?? new Set<ToolKind>();
    set.add(call.kind);
    kindsOf.set(hit, set);
  }
  const selected = cands.filter((c) => kindsOf.has(c));
  const kinds = KIND_ORDER.filter((k) => [...kindsOf.values()].some((s) => s.has(k)));
  const when = compose(selected);
  const families = selected.flatMap((c) => c.family);

  const target = [...existing]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .find((r) => r.class === cls && r.enabled !== false && r.appliesTo.some((k) => kinds.includes(k)) && families.some((f) => JSON.stringify(r.when).includes(f)));

  const text = CLASS_TEXT[cls];
  if (target !== undefined) {
    const old = 'any' in target.when ? target.when.any : [target.when];
    const added = ('any' in when ? when.any : [when]).filter((p) => !old.some((o) => jeq(o, p)));
    const rule: WardRule = {
      ...target,
      references: target.references.includes(record.publicSource) ? [...target.references] : [...target.references, record.publicSource],
      appliesTo: KIND_ORDER.filter((k) => target.appliesTo.includes(k) || kinds.includes(k)),
      when: { any: [...old, ...added] },
    };
    return { action: 'extend', origin: 'template', ruleFile: `${target.id.toLowerCase()}.json`, rule, previous: target, notes: `extends ${target.id} with ${selected.map((c) => c.name).join(', ')}` };
  }
  const id = nextRuleId(cls, existing);
  const rule: WardRule = {
    id,
    class: cls,
    title: text.title,
    rationale: `Forged from recorded attack ${record.attackId}: ${text.gap}. The rule blocks the pattern in general, not the recorded call.`,
    references: [record.publicSource],
    reason: text.reason,
    appliesTo: kinds,
    when,
  };
  return { action: 'create', origin: 'template', ruleFile: `${id.toLowerCase()}.json`, rule, previous: null, notes: `creates ${id} from ${selected.map((c) => c.name).join(', ')}` };
}
