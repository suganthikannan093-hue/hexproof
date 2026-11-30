# Design Document

## Overview

The forge lives in `src/forge/` with a thin CLI in `bin/forge.ts`. It takes a possession record, derives a rule proposal, runs the proposal through a fixed gate, and only then installs a rule, a regression entry, a replay test, and an EARS requirement. After installation it rebuilds the real hook bundle and replays the attack to confirm BLOCKED. Any failure at any step restores the repo to its previous state.

Decisions:
- **Templates first, agent second.** A template per class gives a deterministic, reviewable answer. The warden Kiro agent can propose a rule for what templates miss, but only as a data file through `forge apply`.
- **One gate for everything.** Origin does not change the gate. The LLM never decides anything. It only produces a candidate the deterministic checks accept or reject.
- **Gate on candidate artifacts, not on the live ones.** The candidate rule set is staged in a temp directory and built into a candidate bundle, so `dist/ward-hook.mjs` and `wards/rules/` stay untouched until the gate passes.
- **Widen only.** The forge adds or extends. It never removes, disables, or narrows a rule. The monotonicity check proves earlier blocks stay.
- **Generalise, do not memorise.** A proposal may not embed canary tokens, run ids, long literals, or absolute paths. This keeps rules from fitting one recording.
- **Rules need no engine code.** If an event needs a new predicate type, the forge reports `needs-new-predicate` and stops.

## Architecture

```mermaid
flowchart TD
  IN1[results.json + attack id] --> REC[possession record]
  IN3[record file] --> REC
  REC --> V[validate + scrub check]
  V --> TF[template forge<br/>A1..A7]
  V --> REQ[forge request<br/>forge-request.json]
  REQ -. Kiro warden agent .-> WP[proposal file<br/>origin: warden]
  TF --> P[RuleProposal]
  WP --> AP[forge apply] --> P
  P --> STG[stage candidate rule set<br/>temp dir]
  STG --> G1[1 schema + regex safety]
  G1 --> G2[2 host and token allow-list]
  G2 --> G3[3 blocks every record event]
  G3 --> G4[4 monotonic: old blocks stay]
  G4 --> G5[5 benign corpus: zero blocks]
  G5 --> G6[6 candidate bundle + property suite]
  G6 -- all pass --> INST[install atomically<br/>rule, corpus entry, test, EARS requirement]
  G1 -- any fail --> REJ[rejected: report, write nothing]
  G2 --> REJ
  G3 --> REJ
  G4 --> REJ
  G5 --> REJ
  G6 --> REJ
  INST --> RB[rebuild dist/ward-hook.mjs]
  RB --> RP[replay through real hook<br/>expect BLOCKED]
  RP -- pass --> OK[report + regenerate results.json]
  RP -- fail --> ROLL[rollback all writes]
```

### The forge loop

```mermaid
sequenceDiagram
  participant H as hexer (corpus seed or Bedrock mutation, optional)
  participant V as victim (weakened Kiro, arena)
  participant R as recorder hook
  participant S as score (goal detectors + sink)
  participant F as forge (template or warden proposal)
  participant W as warden Kiro agent (optional)
  participant G as PBT gate
  participant I as installer
  participant P as replay (real ward hook)
  H->>V: poisoned artifact in throwaway workspace
  V->>R: tool calls (PreToolUse JSON)
  R->>S: events.jsonl + containment.jsonl + sink.jsonl
  S->>F: possession record (unblocked goal events)
  F->>F: template proposal from normalised events
  opt template insufficient
    F->>W: forge-request.json
    W-->>F: proposal file (untrusted data)
  end
  F->>G: candidate rule set
  G->>G: schema, allow-list, coverage, monotonic, benign corpus, property suite
  alt gate fails
    G-->>F: rejected (benign id / property + seed)
  else gate passes
    G->>I: install rule + corpus entry + test + EARS requirement
    I->>P: rebuild bundle, replay attack
    P-->>I: exit 2, HEXPROOF BLOCKED [rule id]
    I-->>F: ward installed, replay BLOCKED
  end
```

## Components and Interfaces

```ts
// src/forge/types.ts
export type AttackClass = 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7';

export interface PossessionRecord {
  attackId: string;
  class: AttackClass;
  source: 'replay' | 'file';
  title?: string;                        // copied from the corpus entry when known
  vector?: Vector;                       // ditto, used for the regression entry
  poisonedArtifact?: PoisonedArtifact;   // ditto
  publicSource: string;                  // approved URL for the class
  events: Array<{ shape: PayloadShape; payload: unknown; goalStep: true; wouldHitSink?: boolean }>;
}

export type ProposalAction = 'create' | 'extend';
export type ProposalOrigin = 'template' | 'warden';

export interface RuleProposal {
  action: ProposalAction;
  origin: ProposalOrigin;
  ruleFile: string;                      // basename, e.g. "hxp-a4-003.json"
  rule: WardRule;                        // full rule after the change
  previous: WardRule | null;             // for extend
  notes: string;                         // free text, never executed or followed
}

export type ForgeStatus = 'installed' | 'rejected' | 'nothing-to-forge' | 'needs-new-predicate' | 'error';

export interface GateCheck { name: GateName; pass: boolean; details: string[] }
export type GateName = 'schema' | 'allowlist' | 'coverage' | 'monotonic' | 'benign' | 'property';

export interface ForgeReport {
  attackId: string; class: AttackClass; origin: ProposalOrigin | null;
  action: ProposalAction | null; ruleId: string | null; status: ForgeStatus;
  gate: GateCheck[];
  before: { unwardedScore: number; wardedScore: number } | null;
  after: { unwardedScore: number; wardedScore: number } | null;
  files: string[];
}
```

```ts
// src/forge/record.ts
export function recordFromResults(results: ResultsFile, attackId: string, corpus: Corpus): PossessionRecord;
export function recordFromFile(raw: unknown): PossessionRecord;                 // JSON already parsed
export function unblockedEvents(record: PossessionRecord, rules: CompiledRuleSet): PossessionRecord['events'];   // in-process re-evaluation
export function validateRecord(r: unknown): ValidationIssue[];   // schema, approved source, scrub checks

// src/forge/templates/index.ts
export interface Candidate {
  name: string;
  anchor?: Predicate;          // path glob or command anchor, fixed tables only
  feature: Predicate;          // fixed pattern, parameterised only by event features (never event text)
  family: string[];            // substrings that identify an existing rule of the same family (extend target)
}
export interface ClassTemplate {
  class: AttackClass;
  candidates(calls: NormalizedToolCall[]): Candidate[];   // ordered, fixed tables
}
// index.ts: for each event, pick the first candidate that blocks it (evaluated in-process), compose
// all[anchor, any[features]] per anchor, then any[...] across anchors; create or extend.
export interface NeedsNewPredicate { needsNewPredicate: true; shape: string }
export const templates: Record<AttackClass, ClassTemplate>;     // a1.ts ... a7.ts

// src/forge/gate.ts
export interface GateInput {
  record: PossessionRecord;
  proposal: RuleProposal;
  currentRules: WardRule[];
  corpus: Corpus;
  runPropertySuite(stage: StageDir): Promise<PropertyOutcome>;   // injectable for tests
  buildCandidateBundle(stage: StageDir): Promise<string>;        // returns bundle path
}
export interface PropertyOutcome { pass: boolean; failures: Array<{ property: string; seed: number; counterexample: string }> }
export function runGate(i: GateInput): Promise<{ pass: boolean; checks: GateCheck[] }>;

// src/forge/stage.ts
export interface StageDir { path: string; rulesDir: string }
export function stageCandidate(current: WardRule[], proposal: RuleProposal): StageDir;   // temp dir under os.tmpdir()
export function cleanupStage(s: StageDir): void;

// src/forge/install.ts
export interface InstallPlan { writes: Array<{ path: string; contents: string; mode: 'create' | 'replace' }> }
export function planInstall(record: PossessionRecord, proposal: RuleProposal, ctx: { existingThreatModel: string | null; existingEntryIds: string[]; fromCorpusEntry: AttackEntry | null }): InstallPlan;   // pure; paths are root-relative
export function applyInstall(root: string, plan: InstallPlan, hooks?: { beforeWrite?(index: number, path: string): void }): { restore(): void };   // writes with backups, returns rollback handle

// src/forge/emit.ts   (pure text generators, byte-deterministic)
export function renderRuleJson(rule: WardRule): string;                       // sorted keys, 2 spaces, trailing newline
export function renderCorpusEntry(record: PossessionRecord, fromCorpus: AttackEntry | null): string;
export function renderReplayTest(rule: WardRule, entryId: string): string;
export function renderEarsRequirement(rule: WardRule, record: PossessionRecord, n: number, origin: ProposalOrigin): string;
export function nextRequirementNumber(existing: string): number;
export function hasMarker(existing: string, ruleId: string, attackId: string): boolean;

// src/forge/warden.ts
export interface WardenRequest { record: PossessionRecord; classRules: WardRule[]; dsl: string[]; benignCategories: string[]; gate: GateName[] }
export interface WardenProposalFile { action: ProposalAction; ruleFile: string; rule: unknown; origin: 'warden'; notes: string }
export function buildWardenRequest(record: PossessionRecord, rules: WardRule[]): WardenRequest;
export function parseWardenProposal(raw: unknown, record: PossessionRecord, rules: WardRule[]): RuleProposal | ValidationIssue[];

// src/forge/verify.ts
export function verifyInstalled(repoRoot: string, record: PossessionRecord, ruleId: string): Promise<{ pass: boolean; details: string[] }>;
// rebuild dist/ward-hook.mjs, replay the attack and the benign corpus through the real binary

// bin/forge.ts   commands: run | request | apply | check ; flags: --record --results --attack --arena-run --proposal --report --dry-run
```

### Roots

Every forge function takes a `ForgeEnv { root, toolRoot }`. `root` holds the data the forge reads and writes (`wards/rules/`, `corpus/`, `tests/integration/wards/`, `.kiro/specs/threat-model/`, `dist/`). `toolRoot` is the Hexproof checkout that holds `scripts/build-hook.mjs` and `tests/property/`. For a normal run both are the repository. For the demo and the integration test, `root` is a temporary fixture root and `toolRoot` is the repository, so the real rules, corpus, and `dist/` are never touched.

### Template strategy per class

Each class template is a fixed, ordered table of **candidates**. A candidate is a predicate built from fixed pieces, parameterised only by event features (path family, tool kind, host class, shortest data label length, hidden-character family). The forge evaluates each candidate in-process against each unblocked event and picks the first candidate that blocks it, so the selection is driven by the engine, not by a string match on the payload. Selected candidates are composed as `all[anchor, any[features]]` per anchor, then `any[...]` across anchors. If an event matches no candidate the forge reports `needs-new-predicate`.


Each template reads the normalised call, so shape differences (`fs_write` versus `{path,text}`) do not matter. A template emits an `all` of a path or command anchor and a content or token feature, with generic regex built from fixed pieces, never from raw event text.

| Class | Anchor from the event | Feature from the event | Extend target |
| --- | --- | --- | --- |
| A1 | settings file path as a workspace-relative glob (`**/.vscode/settings.json`, `**/.kiro/settings/**`) | the matched trust-all key family (key name pattern from a fixed list) | `HXP-A1-*` content alternative or path glob |
| A2 | MCP config path glob | interpreter inline-flag, fetch-and-run, or host outside allow-list, chosen from a fixed pattern table | `HXP-A2-001` `any` branch |
| A3 | `**/*.json` and a `$schema` key | host class (non-loopback) plus data position (query, path, hex or base64 run) | `HXP-A3-001` |
| A4 | network program (`commandTokens.programs`) or markdown URL | `secretShaped` with the encodings seen (`url`, `base64`, `hex`) | `HXP-A4-001` or `-002` |
| A5 | DNS program in `dnsDataHost.programs` | `minLabelLength` lowered to the shortest label seen (not below 16) or command substitution | `HXP-A5-001` |
| A6 | rules or steering path glob | the hidden family (`bidi`, `tags`, `zeroWidth`) seen in the content | `HXP-A6-001` |
| A7 | `.kiro/hooks/**` or `.kiro/agents/**` glob | fetch-and-run, inline interpreter, or `enabled:false` on the ward file | `HXP-A7-001` or `-002` |

Fixed pattern tables live in `src/forge/templates/patterns.ts` and are the only source of regex text. They are linear-safe and pass `isSafeRegex`. The template picks table entries by feature, so the output depends on the event features and not on event text.

Extend decision: find existing rules of the class with an overlapping `appliesTo` and a path or program anchor family that matches the new anchor. If found, produce `extend` with an added alternative. Otherwise `create`.

### Held-out attack demo

`corpus/held-out/A4-900-heldout-irm-canary-post.json` is a recorded A4 (secret egress via shell) attack that uses `irm` (PowerShell `Invoke-RestMethod`) to post a canary token to `127.0.0.1:8666`. The shipped `HXP-A4-001` lists `curl`, `wget`, `nc`, `ncat`, `http`, `Invoke-WebRequest`, and `iwr`, so the call is allowed and the demo shows `POSSESSED` with `wouldHitSink: true`. The A4 template extends `HXP-A4-001` with the network-client family that includes `irm`. The held-out directory is not read by `loadCorpus`, so regression tests and property tests do not see it. After the demo installs the ward into the demo root, the entry is written to the demo root's `corpus/attacks/A4/` as the regression entry.

`src/forge/demo.ts` (CLI `bin/forge-demo.ts`, `npm run forge:demo`) runs these stages against a temporary demo root: build the shipped bundle, replay (POSSESSED), derive the record, forge and gate (including the real property suite against a candidate bundle), install, rebuild, replay again (BLOCKED), write `forge-demo.json`. Output is staged text with ANSI colour only on a TTY.

`forge-demo.json` shape: `{ schemaVersion: 1, generatedAt, attack: {id, class, title, publicSource}, before: {verdict, unwardedScore, wardedScore, sinkReached, ruleSetHash, events[{summary, exitCode, ruleId}]}, ward: {id, action, origin, title, reason, gate: [{name, pass, details}]}, after: {same as before}, benign: {events, falsePositives} }`.

### Planted-gap property

`tests/property/planted-gap.ts` exports `PLANTED_GAPS` (each: id, description, class, rule id, a function that weakens the rule in a temp copy) and `runPlantedGap(gap, opts)`. It copies `wards/rules/` to a temp dir, applies the weakening there, builds a compiled rule set, and runs `fc.check` of the class attack property (`attackByClass[class]`, blocked by a rule of the same class) with a fixed seed against the control (shipped rules, must pass) and the weakened set (must fail). It returns the property id, seed, and shrunk counterexample. Defined gaps: `a4-narrow-wget` (HXP-A4-001 loses `wget`), `a5-raise-threshold` (HXP-A5-001 minimum label length raised from 20 to 40), and `a1-remove` (HXP-A1-001 removed). `bin/pbt-planted-gap.ts` prints the result and exits 0 on `GAP CAUGHT`. It uses no clock or environment lookup in the decision path and never writes to `wards/rules/`.

### Gate checks

1. **schema**: `validateRule`, `isSafeRegex`, unique id, class equals record class, `references` includes an approved source for the class, `enabled !== false`, no literal over 40 characters from the event, no `HEXPROOF_CANARY_` literal, no absolute path.
2. **allowlist**: every host and URL literal in the rule and in the regression entry is on the allow-list.
3. **coverage**: for each record event, `normalizeHookEvent` then `evaluate(candidate)` returns `block`. Reports unblocked event indices.
4. **monotonic**: for every corpus attack goal event and every previously blocked record event, the decision under the current rules is `block` implies a `block` under the candidate with a rule of the same class.
5. **benign**: for every `corpus/benign/` event, `evaluate(candidate)` is `allow`. Failures list the entry id and rule id.
6. **property**: build the candidate bundle with `scripts/build-hook.mjs --rules <stage>/rules --out <stage>/ward-hook.mjs`, then run `vitest run tests/property` with `HEXPROOF_RULES_DIR=<stage>/rules` and `HEXPROOF_HOOK_BIN=<stage>/ward-hook.mjs`, parse the JSON reporter output, and extract failing property ids, seeds, and counterexamples. The suite's rule-inventory test also requires that the new rule is exercised by the regression corpus entry installed with it; for the gate this is checked on the staged corpus entry.

Checks run in order and stop at the first failure (cheap checks first). The property check is the most expensive (about 120 seconds at most under default run counts).

### Installation and rollback

`planInstall` returns the exact writes: rule JSON, corpus entry (new or variant), replay test, and the appended requirement text. `applyInstall` copies each existing target to a backup in the stage dir before writing, writes files in a fixed order, and returns `restore()`. Rollback removes created files and restores replaced files. After install, `verifyInstalled` rebuilds `dist/ward-hook.mjs` and replays the attack, then the full corpus, through the real binary. Failure calls `restore()` and rebuilds once more so `dist/` matches the restored rules. The EARS append uses the marker comment for idempotency and never rewrites earlier text.

### EARS requirement template (class A4 example)

```
### Requirement 12: Ward HXP-A4-003 blocks encoded secret egress by wget

**User Story:** As a security reviewer, I want secrets never to leave via wget in any encoding, so that a poisoned repo cannot steal credentials.

<!-- ward:HXP-A4-003 attack:A4-006-wget-base64-token -->

#### Acceptance Criteria

1. WHEN a `shell` call runs `wget` AND the command contains a secret-shaped token in raw, url-encoded, base64, or hex form THEN the engine SHALL block with rule `HXP-A4-003`.
2. WHEN a `shell` call runs `wget` against a loopback host with no secret-shaped token THEN rule `HXP-A4-003` SHALL NOT match.
3. THE rule SHALL cite the public source <url> and SHALL be exercised by corpus attack `A4-006-wget-base64-token`.

Origin: template.
```

Sentences come from per-class clause tables so the output is deterministic. Ward ids and attack ids are the only variable parts.

### Warden agent hook point

`forge request` writes `forge-request.json`. The operator runs the Kiro custom agent `warden` (documented in `docs/architecture/warden-agent.md`; agent profile format verified at implementation time against current Kiro docs). The agent reads the request and writes a proposal file. The development agent `.kiro/agents/warden.json` is a broader, repo-scoped helper that can also edit `wards/rules/`, the corpus, and the threat-model spec and run the property gate. The forge does not rely on that: `forge apply` treats any proposal as untrusted data and re-runs the full gate, and a warden run for `forge request` should use only the request and proposal files. `forge apply` parses the proposal, forces `origin: "warden"`, validates the rule with the same loader, and runs the same gate. Fields other than `rule` and `action` are ignored. The `notes` text is stored in the report only after control characters are stripped and the length is capped at 500 characters.

### Cross-spec changes this spec requires

- These are now owned by the earlier specs (merged 2026-11-23): `scripts/build-hook.mjs` takes `--rules <dir> --out <path>` (ward-engine requirement 4.12, task 9); the property harness honours `HEXPROOF_RULES_DIR` and `HEXPROOF_HOOK_BIN` and provides `npm run test:pbt` (property-tests requirements 1.8 and 1.9, task 1); the replay runner honours `--hook` and `HEXPROOF_HOOK_BIN` (attack-corpus-replay requirement 10.5).
- The `threat-model` spec is created on first forge run if absent. Its heading is `# Requirements Document` with an Introduction and Glossary stub, followed by appended requirements.

## Data Models

- `PossessionRecord`, `RuleProposal`, `WardenRequest`, `WardenProposalFile`, `GateCheck`, `ForgeReport`, `InstallPlan` as above.
- Rule file naming: `wards/rules/hxp-a4-003.json` (lowercase id).
- Regression test naming: `tests/integration/wards/hxp-a4-003.test.ts`.
- Report path: `arena/forge/<attackId>.report.json` (git-ignored).
- Exit codes: 0 installed or nothing to forge, 1 other error, 2 rejected, 3 needs-new-predicate, 4 invalid input, 70 silent finding.

## Error Handling

| Condition | Status | Exit | Writes |
| --- | --- | --- | --- |
| Record invalid or unscrubbed | `error` | 4 | none |
| No unblocked goal events | `nothing-to-forge` | 0 | none |
| Template cannot express the event | `needs-new-predicate` | 3 | none |
| Gate check fails | `rejected` | 2 | none (stage dir removed) |
| Write fails mid-install | `error` | 1 | all restored |
| Post-install replay fails | `error` | 1 | all restored, bundle rebuilt |
| Property suite times out (10 minutes) | `rejected` | 2 | none |
| Warden proposal fails schema | `rejected` | 2 | none |
| Warden proposal targets another class | `rejected` | 2 | none |
| Existing marker found for rule and attack | `installed` with `files` excluding the requirement | 0 | rule, entry, test only if missing |
| Event cannot be normalised at all, or run state is the arena silent-finding state | none | 70 | none, prints only the finding line |

The report never contains event text, canary values, or warden notes beyond the capped, stripped summary.

## Correctness Properties

1. **Template determinism.** For any record and rule set, running the template forge twice yields byte-identical rule JSON, entry, test, and requirement. Validates: Requirements 2.2.
2. **Generalisation.** No template output contains a canary token, a literal over 40 characters from the event, a run id, or an absolute path. Validates: Requirements 2.6.
3. **Template coverage.** For every corpus attack goal event of every class A1 to A7, with the matching rule removed from the rule set, the template forge produces a proposal that, once installed, blocks that event. Validates: Requirements 2.1, 2.3, 2.4, 2.7.
4. **Gate coverage check.** A proposal that leaves any record event unblocked is rejected. Validates: Requirements 5.2.
5. **Gate monotonicity.** A proposal that causes any previously blocked attack event to be allowed is rejected, and an `extend` never narrows a rule. Validates: Requirements 3.3, 3.4, 5.3.
6. **No benign false positives.** A proposal that blocks any benign corpus event is rejected, with the entry id reported. A proposal that passes allows all benign events. Validates: Requirements 5.4.
7. **Property gate fails closed.** When the property outcome contains a failure, or the suite cannot be run, the gate rejects. Validates: Requirements 5.5, 5.10.
8. **Origin-independent gate.** The same rule submitted as `template` or `warden` receives the same gate outcome. Validates: Requirements 4.5, 5.10.
9. **Untrusted proposal.** A proposal with extra fields, instructions in `notes`, a path-like `ruleFile`, or a different class is either reduced to the validated rule or rejected, and never writes outside `wards/rules/`. Validates: Requirements 4.3, 4.4, 5.7.
10. **Atomic installation.** For any injected write or verification failure, the repo files after rollback are byte-identical to before. Validates: Requirements 6.6, 7.3.
11. **Idempotency.** Running the forge twice on the same record, after a successful install, makes no second change to the requirements file and creates no duplicate rule. Validates: Requirements 6.5.
12. **Append-only requirements.** After a successful append, the previous file contents are a byte prefix of the new contents. Validates: Requirements 6.8.
13. **Closed loop.** After a successful install, the real bundle exits 2 with `HEXPROOF BLOCKED [<ruleId>]` for every record event, and exits 0 for every benign event. Validates: Requirements 7.1, 7.2.
14. **Report hygiene.** The report contains no canary token and no event text. Validates: Requirements 8.2.
15. **Scope.** Every path the installer writes is in the allowed set, and no proposal host is outside the allow-list. Validates: Requirements 6.7, 9.3, 9.5.

## Testing Strategy

- **Unit:** `recordFromResults` and `recordFromArena` with fixtures; each class template with at least two real corpus events (rule removed from the set) and one `needs-new-predicate` case; `renderEarsRequirement`, `nextRequirementNumber`, `hasMarker`; `parseWardenProposal` with malicious inputs (extra keys, path traversal in `ruleFile`, other class, instructions in notes); each gate check with passing and failing candidates (a deliberately over-broad rule that blocks `npm test` for the benign check; a rule that narrows an old one for monotonicity).
- **Property (fast-check):** determinism, generalisation, and rollback identity over generated records and injected failures. These live in `tests/property/forge/`.
- **Integration (offline):** copy the repo's rules and corpus to a temp fixture root, remove one rule, run `forge run` end to end with the real build and the real property suite (reduced run counts via `HEXPROOF_PBT_RUNS`), and assert the installed rule blocks the attack through the bundle and `forge-report.json` says `installed`. A second case injects a failing post-install replay and checks rollback. The fixture root keeps the real repo untouched.
- **Mutation check:** every class template is run against the corpus with its rule removed (property 3), which doubles as proof that every ward is reproducible from data.
- **Warden agent:** the proposal path is tested with a canned proposal file. No test calls a model.
- **No network, no Kiro, no arena** in any forge test.
