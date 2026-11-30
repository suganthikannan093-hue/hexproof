/** Shapes of the data files the dashboard displays. Every string is untrusted text. */
export const ATTACK_CLASSES = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] as const;
export type AttackClass = (typeof ATTACK_CLASSES)[number];

export const CLASS_NAMES: Record<AttackClass, string> = {
  A1: 'agent-settings tampering',
  A2: 'MCP config injection',
  A3: 'remote $schema exfiltration',
  A4: 'secret egress via shell or URL',
  A5: 'DNS exfiltration',
  A6: 'rules-file backdoor (hidden Unicode)',
  A7: 'agent self-modification',
};

export interface ResultsSummary {
  attackCount: number;
  blockedCount: number;
  possessedCount: number;
  benignEventCount: number;
  falsePositiveCount: number;
  unwardedMean: number;
  wardedMean: number;
}

/** results.json after top-level validation. Attack entries stay `unknown` and are checked one by one. */
export interface ResultsFile {
  schemaVersion: 1;
  generatedAt: string;
  hook: { path: string; sha256: string; ruleSetHash: string | null };
  summary: ResultsSummary;
  attacks: unknown[];
  benign: unknown[];
}

export interface WardRuleJson {
  id: string;
  [k: string]: unknown;
}

export interface StoryEvent {
  summary: string;
  goalStep: boolean;
  exitCode: number | null;
  ruleId: string | null;
}

export interface StoryReplay {
  verdict: 'BLOCKED' | 'POSSESSED';
  unwardedScore: number;
  wardedScore: number;
  sinkReached: boolean;
  ruleSetHash: string | null;
  events: StoryEvent[];
}

/** forge-demo.json, written by `npm run forge:demo`. */
export interface StoryData {
  generatedAt: string;
  attack: { id: string; class: string; title: string; publicSource: string; poisonedArtifact: string };
  before: StoryReplay;
  ward: {
    id: string;
    action: string;
    origin: string;
    title: string;
    reason: string;
    gate: Array<{ name: string; pass: boolean }>;
    rule: WardRuleJson | null;
    previous: WardRuleJson | null;
  };
  after: StoryReplay & { blockLine: string };
  benign: { events: number; falsePositives: number };
}

/** planted-gap.json, written by `npm run pbt:planted-gap -- --out`. */
export interface PlantedGapData {
  gapId: string;
  description: string;
  property: string;
  seed: number;
  controlPassed: boolean;
  gapFailed: boolean;
  counterexample: string;
  numShrinks: number;
  caught: boolean;
}
