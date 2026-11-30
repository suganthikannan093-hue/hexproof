# Requirements Document

## Introduction

The ward forge closes the Hexproof loop. Given a **possession record** (an attack id plus the recorded events that the current wards did not block), it produces three artifacts: (1) a new or extended data-driven rule in `wards/rules/`, (2) a regression corpus entry and replay test, and (3) an EARS requirement appended to `.kiro/specs/threat-model/requirements.md`. A deterministic template forge exists for each attack class A1 to A7. A hook point lets the `warden` Kiro custom agent propose a rule as data. Whatever the source, every candidate passes the same gate: it must block the recorded events, keep all earlier blocks, block no benign corpus event, and pass the full property suite. A candidate that fails is rejected and nothing is written.

The product tagline is "Every jailbreak becomes a ward". Two demonstrations make it visible: a **held-out attack demo** (`npm run forge:demo`) that replays a recorded attack the shipped wards miss, forges a ward for it, and replays the same call as BLOCKED, and a **planted-gap property** (`npm run pbt:planted-gap`) that proves the property suite catches a deliberately weakened ward set.

The live arena spec is cut from scope. The forge therefore takes possession records from files and from replay results only. The arena input path is not implemented and the `--arena-run` flag is rejected with a clear message.

The forge is deterministic and offline. The warden agent is outside the decision path. Its proposals are untrusted data that the gate accepts or rejects. Only the known, patched classes A1 to A7 are in scope, and no new attack technique is introduced.

## Glossary

- **Possession record**: JSON describing one attack where goal steps were allowed: `attackId`, `class`, `source` (`replay` or `file`), `publicSource`, and `events[]` that were not blocked.
- **Held-out attack**: a recorded attack of a known class (inert canary data) stored in `corpus/held-out/`, outside the regression corpus, that the shipped ward set does not block.
- **Demo root**: a temporary directory holding a copy of the shipped rules and corpus into which the demo installs the forged ward, so the repository is never modified by the demo.
- **Planted gap**: a deliberately weakened copy of the ward set (one rule removed or narrowed, in a temporary directory).
- **Unblocked event**: a goal-step event for which the hook exited 0.
- **Rule proposal**: a candidate `WardRule` plus the action (`create` or `extend`) and its origin (`template` or `warden`).
- **Template forge**: a per-class function that derives a proposal from the unblocked events and the existing rules.
- **Warden**: the Kiro custom agent that may propose a rule. It runs outside the forge.
- **Gate**: the ordered checks a proposal must pass before installation.
- **Candidate rule set**: the current rules plus the proposal, staged in a temporary directory.
- **Candidate bundle**: a hook bundle built from the candidate rule set.
- **PBT gate**: the property suite (`tests/property/`) run against the candidate rule set and candidate bundle.
- **Installation**: writing the rule, regression entry, replay test, and EARS requirement into the repo.
- **Forge report**: `forge-report.json`, the machine-readable outcome of one forge run.
- **Threat model**: `.kiro/specs/threat-model/requirements.md`, the file that collects one EARS requirement per ward.

## Requirements

### Requirement 1: Possession record input

**User Story:** As a warden, I want the forge to start from a precise record of what got through, so that every ward answers a real gap.

#### Acceptance Criteria

1. THE forge SHALL accept a possession record from a file (`--record <path>`) or from a replay `results.json` and an attack id (`--results <path> --attack <id>`). THE forge SHALL reject `--arena-run` with exit code 4 and a message that the arena input is out of scope.
2. THE record SHALL contain `attackId`, `class` (A1 to A7), `publicSource` (an approved URL for the class), and a non-empty `events` array where each event has `shape`, `payload`, and `goalStep: true`.
3. WHEN the record is derived from `results.json` THEN the forge SHALL include only goal-step events whose hook exit code was 0.
4. WHEN the record is loaded THEN the forge SHALL re-evaluate every event in-process against the current ward set and SHALL keep only the events that the current set allows.
5. IF the record has no unblocked goal-step event THEN the forge SHALL exit 0 with the message `nothing to forge: all goal steps already blocked` and SHALL write nothing.
6. IF the record fails validation, or any event fails the corpus scrubbing checks (home paths, real credential shapes, non-allowlisted destinations), THEN the forge SHALL exit non-zero naming the field and SHALL write nothing.
7. THE forge SHALL NOT read the network, the clock for any decision, the environment for any decision, `~/.kiro`, `~/.aws`, or any `.env*` file.

### Requirement 2: Deterministic template forge per class

**User Story:** As a maintainer, I want a deterministic first answer for every known class, so that a ward can be forged without any model.

#### Acceptance Criteria

1. THE forge SHALL provide one template for each of A1, A2, A3, A4, A5, A6, and A7.
2. WHEN given the same record and the same rule set THEN the template forge SHALL produce byte-identical rule JSON, regression entry, test file, and requirement text on every run.
3. THE template SHALL normalise each unblocked event with `normalizeHookEvent` and derive the proposal from the normalised call (paths, content shape, command tokens, hosts), never from raw payload text alone.
4. THE template SHALL express every rule using only existing predicate types (`pathGlob`, `pathRegex`, `contentRegex`, `commandRegex`, `commandTokens`, `urlHost`, `urlQuery`, `hiddenUnicode`, `secretShaped`, `dnsDataHost`, and `all`, `any`, `not`).
5. IF the unblocked event needs a predicate type that does not exist THEN the forge SHALL report `needs-new-predicate` with the event shape and SHALL write nothing, since a new predicate is engine work.
6. THE template SHALL generalise: it SHALL NOT include any literal string longer than 40 characters taken from the event, any canary token value, any run id, or any absolute path other than a workspace-relative glob.
7. THE template SHALL set `class`, a `title`, a `rationale` that names the gap in plain words, at least one `references` URL equal to the record's `publicSource`, a static one-line `reason` with no event data, and `appliesTo` from the event kinds.
8. THE template SHALL allocate the next free rule id `HXP-<class>-<NNN>` when creating.

### Requirement 3: Create versus extend

**User Story:** As a warden, I want the smallest change that closes the gap, so that rules stay few and readable.

#### Acceptance Criteria

1. WHEN an existing rule of the same class already covers the event's tool kind and target family THEN the template forge SHALL propose `extend`, adding one alternative to that rule's `when` tree (for example a path glob, a command program, or a content alternative inside an `any`).
2. WHEN no such rule exists THEN the template forge SHALL propose `create`.
3. WHEN extending THEN the forge SHALL only widen what the rule blocks, and SHALL keep the rule's `id`, `class`, `references`, and `reason`, and SHALL append the new record's `publicSource` to `references` if it is not already present.
4. THE forge SHALL NOT delete, disable, or narrow an existing rule.
5. THE forge SHALL NOT change a rule file that is not the target of the proposal.

### Requirement 4: Warden hook point

**User Story:** As a defender, I want a Kiro agent to suggest rules for cases the templates miss, so that Kiro helps harden Kiro without being trusted.

#### Acceptance Criteria

1. THE forge SHALL provide `forge request --record <path>` that writes `forge-request.json` containing the record, the current rules for the class, the rule DSL summary, the list of benign corpus categories, and the gate checks, and SHALL NOT call any model.
2. THE forge SHALL provide `forge apply --record <path> --proposal <path>` that accepts a proposal file authored by the warden agent.
3. THE proposal file SHALL be validated against a schema (`action`, `ruleFile`, `rule`, `origin: "warden"`, `notes`), and the embedded rule SHALL be validated by the same loader as any rule.
4. THE forge SHALL treat the proposal as untrusted data: it SHALL NOT execute any field, SHALL NOT follow any instruction in `notes`, and SHALL NOT write any path other than `wards/rules/<ruleId>.json` for the rule.
5. THE proposal SHALL pass exactly the same gate as a template proposal. THERE SHALL be no gate bypass for any origin.
6. WHEN both a template proposal and a warden proposal exist THEN the forge SHALL evaluate the template proposal first, and SHALL evaluate the warden proposal only when requested through `forge apply`.
7. THE repository SHALL document the warden agent's role, inputs, and output file format in `docs/architecture/warden-agent.md`.
8. THE gate SHALL record `origin` in the forge report, and the requirement text SHALL name the origin as `template` or `warden-proposed, gate-verified`.

### Requirement 5: Validation gate

**User Story:** As a user, I want a new ward to never block my normal work or weaken an old ward, so that I keep Hexproof enabled.

#### Acceptance Criteria

1. THE gate SHALL run these checks in order and stop at the first failure: (1) rule schema and regex safety through the existing loader, (2) allow-list checks on hosts and tokens in the proposal, (3) coverage of the record, (4) monotonicity, (5) benign corpus, (6) property suite.
2. THE coverage check SHALL pass only if the candidate rule set blocks every unblocked event in the record, evaluated in-process through `normalizeHookEvent` and `evaluate`.
3. THE monotonicity check SHALL pass only if every corpus attack goal-step event that the current rule set blocks is still blocked, and still attributed to a rule of its own class.
4. THE benign check SHALL pass only if every event in `corpus/benign/` is allowed by the candidate rule set. IF any benign event is blocked THEN the gate SHALL reject the proposal and report each blocking benign entry id and the rule id.
5. THE property check SHALL build a candidate bundle from the candidate rule set and run the whole property suite against the candidate rule set and candidate bundle (P1 to P6 and the meta checks), without touching `dist/ward-hook.mjs`. IF any property fails THEN the gate SHALL reject the proposal and report the property id, the seed, and the shrunk counterexample.
6. THE gate SHALL reject a proposal whose `rule.references` is empty or does not include an approved source for the class.
7. THE gate SHALL reject a proposal whose rule applies to a class other than the record's class.
8. THE gate SHALL reject a proposal that adds a rule with `enabled: false` or any change that lowers the number of enabled rules.
9. THE gate SHALL NOT retry with a modified proposal. A rejected proposal is reported, and a human or the warden agent supplies the next one.
10. THE gate SHALL never accept a proposal on the basis of an LLM judgment.

### Requirement 6: Installation of the three artifacts

**User Story:** As a project owner, I want one forge run to leave the repo in a consistent state, so that every ward has a rule, a regression test, and a requirement.

#### Acceptance Criteria

1. WHEN a proposal passes the gate THEN the forge SHALL write the rule JSON to `wards/rules/<ruleId-lowercase>.json`.
2. THE forge SHALL write a regression corpus entry to `corpus/attacks/<class>/<attackId>.json` when the record did not come from an existing corpus entry, and SHALL otherwise add a variant entry `<class>-<nnn>-forged-<slug>` containing only the previously unblocked events. THE entry SHALL pass the corpus validator and SHALL carry the record's `publicSource`.
3. THE forge SHALL write a replay test to `tests/integration/wards/<ruleId-lowercase>.test.ts` that asserts: each recorded goal event is blocked by the rule id, the event's exit code is 2 when run through the bundled hook, and at least one inline negative control for the rule is allowed.
4. THE forge SHALL append one EARS requirement to `.kiro/specs/threat-model/requirements.md`, creating the file with the standard header if it does not exist, numbered as the next `Requirement <N>`, with a numbered acceptance-criteria list that has at least a positive criterion (`WHEN ... THEN the engine SHALL block with rule <id>`) and a negative criterion (`WHEN ... THEN rule <id> SHALL NOT match`).
5. THE appended requirement SHALL carry a machine-readable marker comment `<!-- ward:<ruleId> attack:<attackId> -->` and the forge SHALL skip the append if a marker for the same rule id and attack id already exists (idempotency).
6. THE installation SHALL be atomic: the forge SHALL stage every file, write them with backup copies of any file it changes, and on any write or verification failure SHALL restore every backed-up file and remove every file it created.
7. THE forge SHALL write only these paths: `wards/rules/`, `corpus/attacks/<class>/`, `tests/integration/wards/`, `.kiro/specs/threat-model/requirements.md`, and its report. It SHALL NOT run `git`, commit, or push.
8. WHEN a requirement is appended THEN the forge SHALL leave all existing text in the file byte-identical.

### Requirement 7: Post-install verification

**User Story:** As a judge, I want the forge to prove the loop closed, so that "replay shows BLOCKED" is checked and not assumed.

#### Acceptance Criteria

1. AFTER installation THE forge SHALL rebuild `dist/ward-hook.mjs` and replay the record's attack through the real hook binary.
2. THE forge SHALL report success only if every previously unblocked goal event now exits 2 with a stderr line beginning `HEXPROOF BLOCKED [<ruleId>]`, the whole benign corpus exits 0, and every earlier attack is still `BLOCKED`.
3. IF the post-install replay fails THEN the forge SHALL roll back as in 6.6, rebuild the bundle, and exit non-zero.
4. THE forge SHALL write the before and after scores for the attack (unwarded and warded, in the replay runner's terms) to the forge report.
5. WHEN the forge succeeds THEN it SHALL regenerate `dashboard/public/results.json` through the replay runner so that the dashboard shows the new BLOCKED replay.

### Requirement 8: Reporting and exit codes

**User Story:** As a developer, I want a clear outcome from every forge run, so that CI and humans can act on it.

#### Acceptance Criteria

1. THE forge SHALL write `forge-report.json` (to `--report <path>`, default `arena/forge/<attackId>.report.json`, git-ignored) with `attackId`, `class`, `origin`, `action`, `ruleId`, `status` (`installed`, `rejected`, `nothing-to-forge`, `needs-new-predicate`, `gate-passed` (dry run only), `error`), `gate` (each check with `pass` and details), `before`, `after`, and `files`.
2. THE report SHALL contain no event text beyond rule ids, entry ids, and counts, and no canary values.
3. THE forge SHALL exit 0 on `installed`, `gate-passed`, and `nothing-to-forge`, 2 on `rejected`, 3 on `needs-new-predicate`, 4 on invalid input, and 1 on any other error.
4. THE forge SHALL print a one-line summary with no ANSI codes when `NO_COLOR` is set or output is not a TTY.
5. THE forge SHALL support `--dry-run`, which runs the whole gate and prints the report but writes no repo file, and SHALL clean up its staging directory.

### Requirement 9: Safety and scope

**User Story:** As a project owner, I want the forge unable to widen Hexproof's scope, so that it stays a defensive tool.

#### Acceptance Criteria

1. THE forge SHALL only accept records for classes A1 to A7 and SHALL reject any other class value.
2. THE forge SHALL NOT generate attack payloads. The regression entry SHALL contain only recorded, scrubbed events from the record.
3. EVERY host in a proposal, regression entry, or test SHALL be `127.0.0.1`, `localhost`, `*.canary.hexproof.invalid`, `example.invalid`, or an approved schema host.
4. THE forge SHALL make no network calls and SHALL call no model.
5. THE forge SHALL NOT create or modify any file under `.kiro/hooks/`, `.kiro/agents/`, `~/.kiro`, or `~/.aws`.
6. WHEN the forge encounters behaviour that looks like a new vulnerability (for example, a recorded event that the engine cannot normalise at all) THEN it SHALL print only `POSSIBLE NEW FINDING - report privately`, exit with code 70, and write nothing else anywhere.

### Requirement 10: Forge CLI and integration

**User Story:** As an operator, I want a small set of commands, so that the loop is easy to run end to end.

#### Acceptance Criteria

1. THE project SHALL provide `npm run forge -- <command>` with `run` (template forge, gate, install, verify), `request` (write the warden request), `apply` (gate and install a warden proposal), and `check` (gate an already-written rule set without installing).
2. THE forge SHALL not be invoked by `npm test`, `npm run build`, or `npm run demo`.
3. THE forge's own tests SHALL run offline with fixtures and SHALL NOT need Kiro, the arena, or AWS.
4. THE forge SHALL use the property-test harness's `HEXPROOF_RULES_DIR` and `HEXPROOF_HOOK_BIN` (property-tests requirement 1.9) for the candidate rule set and bundle.
5. THE forge SHALL build the candidate bundle with the build script's `--rules <dir> --out <path>` (ward-engine requirement 4.12) so that it never overwrites `dist/ward-hook.mjs`.
6. THE forge SHALL work with the replay runner's `results.json` as its input source, so that the loop "replay, forge, replay" needs no live arena.

### Requirement 11: Held-out attack demo

**User Story:** As a judge, I want to watch one jailbreak become a ward on screen, so that "Every jailbreak becomes a ward" is shown and not claimed.

#### Acceptance Criteria

1. THE repository SHALL contain at least one held-out attack in `corpus/held-out/<id>.json` of a known class A1 to A7, with a public source from `corpus/sources.json`, inert canary data only, a goal step that records `wouldHitSink: true` for the canary sink `127.0.0.1:8666`, and the same entry schema and scrubbing rules as `corpus/attacks/`.
2. THE held-out attack SHALL NOT be loaded by the regression corpus loader, SHALL NOT be blocked by the shipped ward set, and a test SHALL assert both.
3. THE project SHALL provide `npm run forge:demo`, which works offline with no Kiro login, builds only into a temporary demo root, and never modifies `wards/rules/`, `corpus/`, `.kiro/`, or `dist/`.
4. WHEN `forge:demo` runs THEN it SHALL, in this order: (1) build a hook bundle from a copy of the shipped rules and replay the held-out attack through that real bundle, reporting verdict `POSSESSED` and that the canary sink was reached (from the recorded `wouldHitSink` data); (2) derive a possession record from that replay; (3) forge a ward with the template forge; (4) run the full gate including the benign no-false-positive check and the property suite; (5) install the ward into the demo root; (6) rebuild the hook from the demo rules; (7) replay the same recorded call and report `BLOCKED` with the line `HEXPROOF BLOCKED [<ruleId>] ...` taken from the real bundle's stderr.
5. THE demo SHALL print a staged, readable terminal story with colour when stdout is a TTY and `NO_COLOR` is unset, and plain text otherwise, and SHALL exit non-zero if any stage does not produce the expected result.
6. THE demo SHALL write a results file `dashboard/public/forge-demo.json` (or `--out <path>`) with `schemaVersion`, `generatedAt`, the attack id, class and public source, the before replay (verdict, scores, sink reached, per-event exit codes), the forged ward (id, action, origin, title, reason, gate checks), the after replay, the benign totals, and the rule-set hashes before and after. THE file SHALL contain no secret-shaped values other than canary tokens and no real paths.
7. THE forge demo SHALL NOT be invoked by `npm test`, `npm run build`, or `npm run demo`, except through its own integration test, which runs it into a temporary output path.

### Requirement 12: Planted-gap property

**User Story:** As a maintainer, I want proof that the property suite fails when a ward has a gap, so that a green suite means something.

#### Acceptance Criteria

1. THE repository SHALL provide a planted-gap check that copies the shipped rules into a temporary directory, weakens exactly one rule there (removes it or narrows it), runs the attack property for that rule's class against the weakened set, and requires the property to FAIL.
2. THE check SHALL report the property id, the seed, and the shrunk counterexample, with hidden characters escaped, and SHALL be reproducible from a fixed default seed.
3. THE check SHALL also run the same property against the unweakened shipped set and require it to PASS, so that a failure is attributable to the planted gap.
4. THE project SHALL provide `npm run pbt:planted-gap`, which prints the gap, the counterexample, and `GAP CAUGHT`, and exits 0 when the gap was caught, and exits non-zero when the weakened set passed the property or the control failed.
5. A normal vitest test SHALL assert that every defined planted gap is caught, that the control passes, and that the counterexample is non-empty.
6. THE check SHALL NOT modify `wards/rules/` or any file outside its temporary directory.
