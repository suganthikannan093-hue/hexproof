# Implementation Plan

- [ ] 1. Add the build and harness hooks the forge needs
  - Extend `scripts/build-hook.mjs` with `--rules <dir> --out <path>` so a candidate bundle can be built without touching `dist/ward-hook.mjs`
  - Make the property harness and replay runner honour `HEXPROOF_RULES_DIR` and `HEXPROOF_HOOK_BIN`, with unchanged defaults when unset; the replay runner already takes `--hook`
  - Unit-test that a candidate build writes only to `--out` and that the harness defaults are unchanged
  - _Requirements: 5.5, 10.4, 10.5_

- [ ] 2. Define forge types and the possession record loaders
  - Create `src/forge/types.ts` and `src/forge/record.ts` with `recordFromResults`, `recordFromArena`, and `validateRecord` (approved source per class, scrubbing checks, allow-listed hosts, goal steps only)
  - Unit-test each input path, the `nothing to forge` case, a non-complete or scripted arena run, and invalid or unscrubbed records
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 9.1_

- [ ] 3. Implement deterministic emit functions
  - Create `src/forge/emit.ts` with `renderRuleJson`, `renderCorpusEntry`, `renderReplayTest`, `renderEarsRequirement`, `nextRequirementNumber`, and `hasMarker`, all pure and byte-deterministic (sorted keys, fixed clause tables per class)
  - Unit-test byte-for-byte output on fixtures, marker handling, requirement numbering, and that appended text leaves the earlier text a byte prefix
  - _Requirements: 2.2, 6.2, 6.3, 6.4, 6.5, 6.8_

- [ ] 4. Implement the class templates A1 to A7
  - Create `src/forge/templates/` with `patterns.ts` (fixed, linear-safe pattern tables) and `a1.ts` to `a7.ts`, each deriving a proposal from normalised calls, choosing `create` or `extend`, and reporting `needs-new-predicate` when no existing predicate fits
  - Enforce generalisation (no canary, no literal over 40 characters, no run id, no absolute path) and allocate the next rule id
  - Unit-test each template against two corpus goal events with the class rule removed, and the extend and create decisions
  - _Requirements: 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 9.2, 9.3, 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 5. Implement staging and the validation gate
  - Create `src/forge/stage.ts` and `src/forge/gate.ts` with the six ordered checks (schema, allowlist, coverage, monotonic, benign, property), the candidate bundle build, and the property-suite runner that parses vitest JSON for property ids, seeds, and counterexamples; fail closed on any runner error or timeout (10 minutes)
  - Unit-test each check with passing and failing candidates, including an over-broad rule that blocks a benign entry and a rule that narrows an older one, using an injected property runner
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10_

- [ ] 6. Implement the warden hook point
  - Create `src/forge/warden.ts` with `buildWardenRequest` and `parseWardenProposal`; treat proposals as untrusted data (strip and cap `notes`, force `origin: "warden"`, accept only `wards/rules/<id>.json` targets, same loader, same gate)
  - Write `docs/architecture/warden-agent.md` describing the agent's role, request and proposal formats, and the fact that the gate never trusts it; verify the current Kiro custom agent file format against the docs before adding any agent file
  - Unit-test hostile proposals (extra fields, path traversal in `ruleFile`, other class, instructions in notes) and that origin does not change the gate outcome
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_

- [ ] 7. Implement atomic installation and rollback
  - Create `src/forge/install.ts` with `planInstall` (pure) and `applyInstall` (backups, fixed write order, `restore()`), limited to `wards/rules/`, `corpus/attacks/<class>/`, `tests/integration/wards/`, and the threat-model requirements file (create with standard header if absent)
  - Unit-test rollback after an injected failure at each write, idempotency via the marker, and that no path outside the allowed set can be written
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 9.5_

- [ ] 8. Implement post-install verification and reporting
  - Create `src/forge/verify.ts` (rebuild `dist/ward-hook.mjs`, replay the attack and the benign corpus through the real binary, compare before and after scores) and `src/forge/report.ts` (`ForgeReport`, hygiene checks for event text and canary values)
  - On verification failure restore all files and rebuild; on success regenerate `dashboard/public/results.json` through the replay runner
  - Unit-test report contents and exit-code mapping
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3_

- [ ] 9. Build the forge CLI
  - Create `bin/forge.ts` with `run`, `request`, `apply`, and `check`, flags `--record`, `--results`, `--attack`, `--arena-run`, `--proposal`, `--report`, `--dry-run`; add the `forge` script, add `arena/forge/` to `.gitignore`, and keep the forge out of `test`, `build`, and `demo`
  - Implement the silent-finding path (print only `POSSIBLE NEW FINDING - report privately`, exit 70, write nothing) and no-ANSI output rules
  - Unit-test argument handling, `--dry-run` writing nothing, and exit codes
  - _Requirements: 8.4, 8.5, 9.4, 9.6, 10.1, 10.2, 10.6_

- [ ] 10. Add property tests for the forge
  - Create `tests/property/forge/` with properties for template determinism, generalisation, template coverage over every corpus goal event with its rule removed, gate monotonicity, and rollback identity under injected failures
  - _Requirements: 2.2, 2.6, 3.4, 5.3, 6.6, 10.3_

- [ ] 11. End-to-end integration in a fixture repo
  - Add `tests/integration/forge.test.ts` that copies rules, corpus, and build scripts into a temp root, removes one rule, runs `forge run`, and asserts the installed rule, regression entry, replay test, appended EARS requirement, `installed` report, and BLOCKED replay through the bundle; add cases for a benign-blocking proposal, a property failure, a post-install failure with rollback, and a warden proposal
  - Write the "forge a ward" section in `docs/architecture/ward-forge.md` including the mermaid loop
  - _Requirements: 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 10.3_

- [ ] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Run `npm run forge -- run --dry-run` on a record with every goal step blocked and confirm `nothing-to-forge` and no changed files
  - _Requirements: 1.5, 8.5, 10.2_
