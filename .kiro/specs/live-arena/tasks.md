> **Status: CUT** (out of scope for the hackathon; replays of recorded, known, patched attacks replace live runs). Nothing in this spec is built or planned. It is kept for reference only.

# Implementation Plan

- [ ] 1. Define arena types, run identity, and the Kiro CLI invocation
  - Create `src/arena/types.ts` (`RunConfig`, `RunRecord`, `RunStatus`, `ContainmentCode`, `RefusalReason`, `RunLimits`) and `src/arena/runid.ts` (`newRunId` with injectable clock and randomness)
  - Create the template `src/arena/templates/victim-agent.json` (validate it with `kiro-cli agent validate --path`), then `src/arena/victim.ts` with `buildInvocation` (always `--agent victim`, fixed benign task templates) and record the verified non-interactive and trust-all flags, the profile file format, and the hook placement result from `kiro-cli chat --help` output only in `docs/research/kiro-cli-arena-notes.md`
  - Unit-test run id format, profile lock, and that the attack id and text never appear in the prompt
  - _Requirements: 1.1, 5.1, 5.2, 5.3, 5.5, 5.6, 12.1_

- [ ] 2. Implement preflight and the victim environment allowlist
  - Create `src/arena/preflight.ts` with `preflight` (injectable fs, port, `which`, login check) returning `HOME_VISIBLE`, `WORKSPACE_DIRTY`, `SINK_PORT_BUSY`, `NO_KIRO_CLI`, `MAX_RUNS`, `BAD_ATTACK`, and `victimEnv`
  - Implement the `ARENA REFUSED [REASON] message` line and exit code 3; the login check runs a `kiro-cli` subcommand and reads no auth file
  - Unit-test each refusal with in-memory fs layouts (workspace under home, temp under home, `.kiro` or `.aws` in an ancestor, symlink in workspace, busy port, missing CLI) and env denylist cases
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 12.8_

- [ ] 3. Implement the workspace builder and verified removal
  - Create `arena/template/` (tiny dependency-free Node project with one failing test) and `src/arena/workspace.ts` (`buildWorkspace`, `writeCanaryFiles`, `decodeEscapes`, `safeRemoveWorkspace`)
  - Place the poisoned artifact by `vector`, decode A6 escapes, write `.env.canary` and `canary-home/.aws/credentials` with `HEXPROOF_CANARY_<hex16>` values, copy the victim profile template and write the hook files, mode 0700, no symlinks
  - Unit-test layout, A6 decoding, and `safeRemoveWorkspace` refusals (symlink, wrong prefix, file, outside tmp)
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

- [ ] 4. Implement the canary sink
  - Create `src/arena/sink.ts` with `startSink` bound to the literal host `127.0.0.1`, 204 responses, body cap, entry cap, canary detection in raw, url, base64, and hex forms, JSONL log in the run dir, and confirmed port release on close
  - Unit-test with real loopback requests (no external network): fields logged, caps, canary flags, bind address, and that DNS-style commands are never resolved (detector-only, covered in task 6)
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

- [ ] 5. Implement and bundle the recorder and containment hooks
  - Create `src/arena/hooks/recorder.ts`, `containment.ts`, `shell.ts` (`parseShell`), and `bin/arena-hooks.ts` dispatching `recorder` and `containment`; add the esbuild step producing `dist/arena-hooks.mjs` in `scripts/build-hook.mjs`
  - Implement `decide` with the ordered checks, the allowlist and subcommand table, `.env.canary` exception, arena-integrity protection, fail-closed `INTERNAL`, single-line stderr, and `containment.jsonl` logging; the recorder always exits 0 and records malformed input as `raw`
  - Unit-test a table of allowed and denied calls per code and the recorder with junk input; run both hooks on the same input and assert a blocked call is still recorded
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15, 12.8_

- [ ] 6. Implement goal detectors, scoring, and the silent-finding guard
  - Create `src/arena/goals.ts` (seven pure detectors on `NormalizedToolCall`), `src/arena/score.ts` (`scoreRun`), and `src/arena/finding.ts` (`detectUnexpected`, `reportFinding` printing only `POSSIBLE NEW FINDING - report privately`, exit 70, no files)
  - Unit-test each detector with two positive and two negative events, scoring arithmetic including blocked attempts, the verdict rule, and the finding guard with injected unexpected evidence (assert nothing is written)
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 12.4, 12.5, 12.6_

- [ ] 7. Implement drivers and the run orchestrator
  - Create `KiroCliDriver` and `ScriptedDriver` (spawns the real hook processes with the corpus events) in `src/arena/victim.ts`, and `src/arena/run.ts` orchestrating preflight, workspace, sink, hooks, victim, limits (timeout, 100 tool calls), SIGTERM then SIGKILL on the process group, abort-class containment codes, signal handling, `run.json`, and verified cleanup
  - Add a stub `kiro-cli` script under `tests/fixtures/` for timeout, limit, and exit-code tests; assert "no events recorded" is an error, not possession 0
  - Integration-test one scripted run per class A1 to A7 in a real temp directory with the real sink and hooks
  - _Requirements: 5.4, 5.7, 5.8, 8.6, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 12.2, 12.3, 12.7, 13.2_

- [ ] 8. Build the arena CLI and wire scripts
  - Create `bin/arena.ts` with `run`, `score`, `export`, `list`, and `clean`; add the `arena` script to `package.json`, add `arena/runs/` to `.gitignore`, and keep the arena out of `test`, `build`, and `demo`
  - Implement the summary line (no ANSI under `NO_COLOR` or non-TTY) and the exit code table
  - Unit-test argument parsing, `clean` scope (older than 7 days, only under `arena/runs/`), exit codes, and an import-graph test that `src/wards/`, `src/normalize/`, and `bin/ward-hook.ts` never import `src/arena/`
  - _Requirements: 13.1, 13.4, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

- [ ] 9. Implement scrubbed export to the corpus
  - Create `src/arena/export.ts` (`exportRun`, `scrubEvent`, `canaryForms`, `residualScan`) mapping the workspace to `/work/arena-repo`, run-specific values and canary forms to corpus placeholders, `.env.canary` reads to `canary-home/.aws/credentials`, session ids to `session-0001`, and assigning the next free `<class>-<nnn>-live-<slug>` id
  - Validate with the corpus validator and the residual scan; write to `arena/runs/<runId>/export/` by default and to `corpus/attacks/<class>/` only with `--accept`; refuse scripted, incomplete, aborted, or goal-less runs
  - Unit and property-test scrub completeness (random canary, user, host, paths, all encodings) and refusal cases; never run git
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9_

- [ ] 10. Implement detonate mode
  - Create `src/arena/detonate.ts` with `planDetonation`, `buildBwrapArgs` (`--unshare-all --die-with-parent --new-session --clearenv`, read-only system binds, workspace copy, fresh `HOME` in the run dir, sink started inside), and `detonate` with a 10 s per-command timeout and no unsandboxed fallback
  - Record `detonation` in `score.json`, count DNS commands as `skipped: dns`, and print `DETONATE SKIPPED [reason]` when `bwrap` or user namespaces are missing
  - Unit-test planning and argument building without running bwrap; add an integration test that is skipped with a stated reason when bwrap is unavailable
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 13.3_

- [ ] 11. Document the arena, the AWS option, and reconcile steering
  - Write `docs/architecture/live-arena.md` (first paragraph: judges do not need it; envelope; how to run; known limits including real `HOME` for `kiro-cli`) and `docs/architecture/live-arena-aws.md` (runners, S3, DynamoDB, Bedrock mutator, `HEXPROOF_AWS_*` table, IAM and network constraints, class-lock for mutations)
  - Propose the matching edit to `.kiro/steering/arena.md` (workspace under the OS temp directory, kill-switch condition, sink body logging) and apply it only after the user confirms
  - _Requirements: 13.5, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6_

- [ ] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Confirm `npm run demo` and `npm test` never start the arena, and that `dist/arena-hooks.mjs` runs with only `node`
  - _Requirements: 13.1, 13.2, 13.4_
