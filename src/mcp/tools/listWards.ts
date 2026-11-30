import type { ToolKind } from '../../normalize/types.js';
import type { AttackClass, CompiledRuleSet } from '../../wards/types.js';
import { ToolError } from '../types.js';

export interface WardInfo {
  id: string;
  class: AttackClass;
  title: string;
  rationale: string;
  references: string[];
  reason: string;
  appliesTo: ToolKind[];
  enabled: boolean;
}

export const VALID_CLASSES: readonly AttackClass[] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];

export function listWards(i: { class?: string | undefined }, d: { rules: CompiledRuleSet }): { ruleSetHash: string; wards: WardInfo[] } {
  if (i.class !== undefined && !(VALID_CLASSES as readonly string[]).includes(i.class)) {
    throw new ToolError(`invalid class "${i.class.slice(0, 20)}"; valid values: ${VALID_CLASSES.join(', ')}`);
  }
  const wards = d.rules.rules
    .filter((r) => i.class === undefined || r.class === i.class)
    .map(
      (r): WardInfo => ({
        id: r.id,
        class: r.class,
        title: r.title,
        rationale: r.rationale,
        references: [...r.references],
        reason: r.reason,
        appliesTo: [...r.appliesTo],
        enabled: r.enabled !== false,
      }),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ruleSetHash: d.rules.hash, wards };
}
