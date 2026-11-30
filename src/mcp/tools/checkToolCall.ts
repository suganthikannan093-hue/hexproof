import { normalizeHookEvent } from '../../normalize/index.js';
import type { PayloadSource, ToolKind } from '../../normalize/types.js';
import { decideHookPayload, formatBlockLine } from '../../wards/hook.js';
import type { CompiledRuleSet } from '../../wards/types.js';

export interface CheckInput {
  event: unknown;
}

export interface CheckOutput {
  action: 'allow' | 'block';
  ruleId: string | null;
  reason: string;
  exitCode: 0 | 2;
  /** the line the hook prints on stderr, without the trailing newline; empty on allow */
  stderrLine: string;
  source: PayloadSource;
  kind: ToolKind;
}

/**
 * Same decision as dist/ward-hook.mjs for the same payload (both call decideHookPayload).
 * Evaluates only. Executes nothing, writes nothing.
 */
export function checkToolCall(i: CheckInput, d: { rules: CompiledRuleSet }): CheckOutput {
  const decision = decideHookPayload(i.event, d.rules);
  const call = normalizeHookEvent(i.event);
  const block = decision.exitCode === 2;
  return {
    action: block ? 'block' : 'allow',
    ruleId: decision.ruleId,
    reason: decision.reason,
    exitCode: decision.exitCode,
    stderrLine: block ? formatBlockLine(decision.ruleId ?? 'HXP-INTERNAL', decision.reason).replace(/\n$/, '') : '',
    source: call.source,
    kind: call.kind,
  };
}
