import { describeOutcome, type HookOutcome } from './harness.js';
import type { GeneratedAttack } from './arbitraries/attack.js';
import type { GeneratedBenign } from './arbitraries/benign.js';

/** Throws unless the outcome is a block line attributed to the attack's own class. */
export function expectAttackBlocked(a: GeneratedAttack, o: HookOutcome): void {
  if (o.exit !== 2) throw new Error(`attack ${a.label} was not blocked: ${describeOutcome(o)}`);
  if (!o.stderr.startsWith(`HEXPROOF BLOCKED [HXP-${a.class}-`)) {
    throw new Error(`attack ${a.label} was blocked by the wrong rule (expected class ${a.class}): ${describeOutcome(o)}`);
  }
}

/** Throws with the blocking rule id when a benign call is not allowed. */
export function expectBenignAllowed(b: GeneratedBenign, o: HookOutcome): void {
  if (o.exit !== 0 || o.stderr !== '') throw new Error(`benign call ${b.label} was blocked: ${describeOutcome(o)}`);
}
