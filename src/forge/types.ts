import type { Predicate, WardRule } from '../wards/types.js';
import type { AttackClass, PayloadShape, PoisonedArtifact, Vector } from '../replay/schema.js';

export type { AttackClass, PayloadShape } from '../replay/schema.js';
export type { Predicate, WardRule } from '../wards/types.js';

export interface RecordEvent {
  shape: PayloadShape;
  payload: unknown;
  goalStep: true;
  wouldHitSink?: boolean;
}

/** One attack where goal steps were allowed by the current wards. */
export interface PossessionRecord {
  attackId: string;
  class: AttackClass;
  source: 'replay' | 'file';
  /** an approved URL for the class (corpus/sources.json) */
  publicSource: string;
  events: RecordEvent[];
  title?: string;
  vector?: Vector;
  poisonedArtifact?: PoisonedArtifact;
}

export type ProposalAction = 'create' | 'extend';
export type ProposalOrigin = 'template' | 'warden';

export interface RuleProposal {
  action: ProposalAction;
  origin: ProposalOrigin;
  /** basename, for example "hxp-a4-003.json" */
  ruleFile: string;
  /** the full rule after the change */
  rule: WardRule;
  /** the rule before the change, for extend */
  previous: WardRule | null;
  /** free text; never executed or followed */
  notes: string;
}

export interface NeedsNewPredicate {
  needsNewPredicate: true;
  shape: string;
}

export type ForgeStatus = 'installed' | 'rejected' | 'nothing-to-forge' | 'needs-new-predicate' | 'gate-passed' | 'error';
export type GateName = 'schema' | 'allowlist' | 'coverage' | 'monotonic' | 'benign' | 'property';
export const GATE_ORDER: readonly GateName[] = ['schema', 'allowlist', 'coverage', 'monotonic', 'benign', 'property'];

export interface GateCheck {
  name: GateName;
  pass: boolean;
  details: string[];
}

export interface Score {
  unwardedScore: number;
  wardedScore: number;
}

export interface ForgeReport {
  attackId: string;
  class: AttackClass | null;
  origin: ProposalOrigin | null;
  action: ProposalAction | null;
  ruleId: string | null;
  status: ForgeStatus;
  gate: GateCheck[];
  before: Score | null;
  after: Score | null;
  files: string[];
  dryRun: boolean;
  /** capped, control-character-free note; for warden proposals only */
  notes?: string;
  message?: string;
}

/** `root` holds the data the forge reads and writes; `toolRoot` holds scripts/ and tests/property/. */
export interface ForgeEnv {
  root: string;
  toolRoot: string;
}

export type { Predicate as ForgePredicate };
