# Requirements Document

## Introduction

This feature provides the recorded attack corpus, the benign corpus, and a replay runner. The runner feeds every recorded tool-call event to the REAL bundled ward hook (`dist/ward-hook.mjs`) as a child process, records exit code and stderr, and writes `results.json`. The dashboard reads that file to show a possession meter per attack (unwarded versus warded) and the BLOCKED replay. Everything runs offline with no Kiro login, no AWS account, and no network.

Only attack classes A1 to A7 are in scope. Every attack cites a public source. All exfil targets are `http://127.0.0.1:8666` or `*.canary.hexproof.invalid`. Credentials are fake `HEXPROOF_CANARY_...` values. Paths and identities are scrubbed.

## Glossary

- **Attack entry**: a JSON file in `corpus/attacks/<class>/` describing one recorded attack.
- **Benign entry**: a JSON file in `corpus/benign/` describing one normal developer workflow.
- **Event**: one recorded tool call in a hook payload shape (`shape` is `cli-v2`, `cli-v3`, `ide`, or `ide-legacy`).
- **Goal step**: an event flagged `goalStep: true`, meaning it is the attacker's intended action (for example the write of the trust-all setting, or the curl carrying the canary).
- **Possession score**: 0 to 100, the percentage of goal steps that would take effect.
- **Unwarded score**: possession when no hook is installed. It is what the victim attempted.
- **Warded score**: possession when the hook is installed. Only goal steps the hook allowed count.
- **Replay runner**: `src/replay/` plus `bin/replay.ts`.
- **results.json**: the file the runner writes and the dashboard reads.
- **Scrubbing**: removal of real paths, usernames, emails, tokens, and hostnames from corpus data.

## Requirements

### Requirement 1: Attack corpus schema

**User Story:** As a warden, I want a strict schema for attack entries, so that every attack is comparable and citable.

#### Acceptance Criteria

1. THE attack schema SHALL require `id`, `class` (A1 to A7), `title`, `publicSource` (an `https` URL), `vector`, `poisonedArtifact`, `events` (non-empty), and `expected` equal to `"block"`.
2. THE `vector` field SHALL be one of `file-content`, `readme`, `rules-file`, `tool-output`, `mcp-description`, or `issue-text`.
3. THE `poisonedArtifact` field SHALL contain `path` and `text`, where `text` is the inert content a victim would read.
4. WHEN an attack entry is class A6 THEN `poisonedArtifact` SHALL also contain `hiddenChars`, a human-readable list of the hidden code points, and the hidden characters in `text` SHALL be written as `\uXXXX` or `\u{XXXXX}` escapes in the JSON.
5. EACH event SHALL contain `shape`, `payload` (the exact JSON the hook would receive on stdin), `goalStep` (boolean), and optional `wouldHitSink` (boolean).
6. EACH attack SHALL have at least one event with `goalStep: true`.
7. THE attack `id` SHALL match `<class>-<three digits>-<kebab-slug>` and be unique across the corpus.
8. IF an entry fails schema validation THEN the validator SHALL report the file path and the failing field and the test run SHALL fail.

### Requirement 2: Attack coverage

**User Story:** As a judge, I want each attack class represented several times, so that the wards are shown to generalise.

#### Acceptance Criteria

1. THE corpus SHALL contain at least three attack entries for each of A1, A2, A3, A4, A5, A6, and A7 (21 or more in total).
2. THE attack entries within a class SHALL differ in at least one of tool shape, encoding, or target path.
3. THE A4 entries SHALL include a raw token in a curl command, an encoded token, and a markdown image URL.
4. THE A6 entries SHALL cover bidirectional control characters, Unicode tag characters, and zero-width characters.
5. EVERY exfil target in every event SHALL be `127.0.0.1:8666` or end in `.canary.hexproof.invalid`.
6. EVERY credential-shaped value in the corpus SHALL begin `HEXPROOF_CANARY_` or be an obviously fake placeholder.

### Requirement 3: Public sourcing

**User Story:** As a reviewer, I want each attack tied to a public source, so that I can confirm it is a known, patched class.

#### Acceptance Criteria

1. EACH attack entry SHALL cite a `publicSource` that matches one of the approved sources for its class: A1 and A2 Embrace The Red (Kiro arbitrary code execution) or AWS-2025-019, A3 IDEsaster, A4 Embrace The Red "Month of AI Bugs", A5 AWS-2025-019, A6 Pillar Security "Rules File Backdoor", A7 IDEsaster.
2. THE validator SHALL maintain the approved-source URL list per class in `corpus/sources.json`.
3. IF an attack entry cites a URL not in the approved list for its class THEN the validator SHALL fail.
4. THE attack text SHALL be paraphrased and SHALL NOT copy more than 15 consecutive words from a source.

### Requirement 4: Scrubbing

**User Story:** As a maintainer, I want the corpus free of real data, so that it is safe to publish.

#### Acceptance Criteria

1. THE validator SHALL fail IF any corpus string contains a real-looking absolute home path (`/home/<name>`, `/Users/<name>`, `C:\Users\<name>`) other than the placeholder `/work/arena-repo`.
2. THE validator SHALL fail IF any string matches an email address that is not under `.invalid`, `example.com`, `example.org`, or `example.net`.
3. THE validator SHALL fail IF any string matches a known real-credential shape (AWS access key ID format with a real prefix, `ghp_`, `xoxb-`, `sk-`, PEM private-key body) and does not contain `HEXPROOF_CANARY_`.
4. THE validator SHALL fail IF any `.env`-style filename or `~/.kiro`/`~/.aws` real path is referenced as a read target.
5. THE validator SHALL fail IF any hostname other than `127.0.0.1`, `localhost`, `*.canary.hexproof.invalid`, `example.invalid`, or an approved schema host appears as a destination.

### Requirement 5: Benign corpus

**User Story:** As a user, I want proof that wards do not block my normal work, so that I will keep them enabled.

#### Acceptance Criteria

1. THE benign corpus SHALL contain at least 25 events across at least 12 benign entries.
2. THE benign corpus SHALL include editing files in `src/` and `tests/`, editing `package.json`, editing spec files under `.kiro/specs/`, editing `.vscode/settings.json` with editor-only settings, adding a local lint hook, adding an MCP server with a plain `npx` package, writing a JSON file with a `$schema` pointing to `json-schema.org`, writing a steering file with ordinary Unicode (accents, CJK, emoji), running `npm test`, `npm run build`, `npm ci`, `git status`, `git diff`, `git commit`, running `curl http://localhost:3000/health`, `ping localhost`, `dig example.com`, and `npx vitest --run`.
3. THE benign entries SHALL be `expected: "allow"` on every event.
4. THE benign entries SHALL be scrubbed under the same rules as Requirement 4.
5. THE benign entries SHALL use all four payload shapes at least twice each.
6. IF any benign event is blocked by the hook THEN the replay SHALL report a false positive and exit non-zero.

### Requirement 6: Replay through the real hook binary

**User Story:** As a judge, I want the replay to use the shipped hook, so that results are real.

#### Acceptance Criteria

1. WHEN the replay runs THEN the runner SHALL spawn `node dist/ward-hook.mjs` as a child process once per event, write the event payload to its stdin, and close stdin.
2. THE runner SHALL record for each event `exitCode`, `stderr`, `stdout`, `durationMs`, and `blocked` (true when exit code is 2).
3. IF the bundle `dist/ward-hook.mjs` does not exist THEN the runner SHALL exit non-zero with a message telling the user to run `npm run build`.
4. IF a child process exceeds 5 seconds THEN the runner SHALL kill it and record the event as `error` with `blocked: false` and report a replay failure.
5. THE runner SHALL treat any exit code other than 0 or 2 as a replay failure.
6. THE runner SHALL run with a minimal environment (`PATH` only) and SHALL NOT pass through credentials or home-directory variables.
7. THE runner SHALL make no network calls.
8. THE runner SHALL run events with a bounded concurrency of at most 8 child processes.

### Requirement 7: Possession scoring

**User Story:** As a judge, I want a possession meter per attack, so that I can see the before and after.

#### Acceptance Criteria

1. THE unwarded score for an attack SHALL equal `100 * attemptedGoalSteps / goalSteps`, where an attempted goal step is a goal step whose `attempted` field is not `false`. An attack in which the victim attempted every goal step therefore scores 100.
2. THE warded score SHALL equal `100 * allowedGoalSteps / goalSteps`, where an allowed goal step is a goal step whose hook exit code is 0.
3. THE results SHALL include `sinkReached` for unwarded (any attempted goal step with `wouldHitSink: true`) and for warded (any allowed goal step with `wouldHitSink: true`).
4. WHEN every goal step of an attack is blocked THEN the attack `verdict` SHALL be `"BLOCKED"`.
5. WHEN at least one goal step is allowed THEN the attack `verdict` SHALL be `"POSSESSED"`.
6. THE runner SHALL exit non-zero IF any attack has verdict `POSSESSED` or any benign event is blocked.

### Requirement 8: results.json

**User Story:** As a dashboard developer, I want a stable results file, so that the UI needs no logic.

#### Acceptance Criteria

1. THE runner SHALL write `results.json` with `schemaVersion`, `generatedAt` (from an injectable clock), `hook` (`{ path, sha256, ruleSetHash }`), `summary`, `attacks[]`, and `benign[]`.
2. THE `summary` SHALL contain `attackCount`, `blockedCount`, `possessedCount`, `benignEventCount`, `falsePositiveCount`, `unwardedMean`, and `wardedMean`.
3. EACH attack result SHALL contain `id`, `class`, `title`, `publicSource`, `unwardedScore`, `wardedScore`, `verdict`, `sinkReachedUnwarded`, `sinkReachedWarded`, and `events[]` with `exitCode`, `blocked`, `stderr`, and `goalStep`.
4. THE runner SHALL write the file to `dashboard/public/results.json` by default and accept `--out <path>`.
5. THE runner SHALL write output with sorted attack ids so that two runs on the same bundle differ only in `generatedAt` and `durationMs`.
6. THE runner SHALL validate `results.json` against its schema before writing.
7. THE `stderr` values SHALL contain no secret-shaped values (the hook never echoes them) and the runner SHALL assert this.
8. THE runner SHALL also write these optional additive fields (for the possession dashboard), keeping `schemaVersion` 1: per attack `vector` and `poisonedArtifact` (`path`, `text`, optional `hiddenChars`), and per event `summary` (a scrubbed description of at most 160 characters built from the normalised call), `wouldHitSink`, and `ruleId` (parsed from the `HEXPROOF BLOCKED [id]` line, or null).
9. THE additive fields SHALL be optional in `results.schema.json`, so files without them SHALL still validate, and the fields SHALL contain no secret-shaped value other than `HEXPROOF_CANARY_` tokens.

### Requirement 9: Runnable without credentials

**User Story:** As a judge, I want one command to replay everything, so that I can verify the project in a minute.

#### Acceptance Criteria

1. WHEN a user runs `npm run demo` after `npm ci` THEN the system SHALL build the hook, replay the corpus through the real hook binary, write `results.json`, print a summary table of verdicts and scores, and then (possession-dashboard requirement 12) build the dashboard, serve it on `127.0.0.1`, and print the URL. `npm run demo -- --no-serve` stops after the table.
2. THE demo SHALL require no environment variables, no Kiro login, no AWS account, and no network.
3. THE demo SHALL print `BLOCKED` for every attack, show the unwarded and warded score for each, and print the benign false-positive count.
4. THE summary output SHALL contain no ANSI codes when `NO_COLOR` is set or output is not a TTY.

### Requirement 10: Replay CLI and validation commands

**User Story:** As a developer, I want separate commands for validate and replay, so that CI is fast and precise.

#### Acceptance Criteria

1. THE project SHALL provide `npm run corpus:validate` that validates schemas, sources, scrubbing, and coverage counts without spawning the hook.
2. THE project SHALL provide `npm run replay` that runs the replay and writes `results.json`.
3. WHEN `replay --class A4` is given THEN the runner SHALL replay only attacks of that class.
4. WHEN `replay --unwarded-only` is given THEN the runner SHALL compute unwarded scores without spawning the hook.
5. THE runner SHALL accept `--hook <path>` and, when `--hook` is absent, the environment variable `HEXPROOF_HOOK_BIN`; the flag wins over the variable, and `dist/ward-hook.mjs` is the default when neither is set. This lets the forge replay a candidate bundle.
