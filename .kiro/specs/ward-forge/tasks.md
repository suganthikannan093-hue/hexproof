# Implementation Plan

- [x] 1. Verify the build and harness hooks the forge needs
  - Confirm that `scripts/build-hook.mjs` takes `--rules <dir> --out <path>` (ward-engine task 9) and that the property harness and replay runner honour `HEXPROOF_RULES_DIR` and `HEXPROOF_HOOK_BIN` (property-tests task 1, replay task 9); add anything missing
  - Add a forge-level test that a candidate build writes only to `--out` and that defaults are unchanged
  - _Requirements: 5.5, 10.4, 10.5_

- [x] 2. Define forge types and the possession record loaders
  - Create `src/forge/types.ts` and `src/forge/record.ts` with `recordFromResults`, `recordFromFile`, `unblockedEvents`, and `validateRecord` (approved source per class, scrubbing checks, allow-listed hosts, goal steps only). The arena input is out of scope (live-arena is cut)
  - Unit-test each input path, the `nothing to forge` case, and invalid or unscrubbed records
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 9.1_

- [x] 3. Implement deterministic emit functions
  - Create `src/forge/emit.ts` with `renderRuleJson`, `renderCorpusEntry`, `renderReplayTest`, `renderEarsRequirement`, `nextRequirementNumber`, and `hasMarker`, all pure and byte-deterministic (sorted keys, fixed clause tables per class)
  - Unit-test byte-for-byte output on fixtures, marker handling, requirement numbering, and that appended text leaves the earlier text a byte prefix
  - _Requirements: 2.2, 6.2, 6.3, 6.4, 6.5, 6.8_

- [x] 4. Implement the class templates A1 to A7
  - Create `src/forge/templates/` with `patterns.ts` (fixed, linear-safe pattern tables), `a1.ts` to `a7.ts` (candidate tables) and `index.ts` (engine-driven candidate selection, `create` or `extend`, `needs-new-predicate` when no candidate blocks an event)
  - Enforce generalisation (no canary, no literal over 40 characters, no run id, no absolute path) and allocate the next rule id
  - Unit-test each template against two corpus goal events with the class rule removed, and the extend and create decisions
  - _Requirements: 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 9.2, 9.3, 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 5. Implement staging and the validation gate
  - Create `src/forge/stage.ts` and `src/forge/gate.ts` with the six ordered checks (schema, allowlist, coverage, monotonic, benign, property), the candidate bundle build, and the property-suite runner that parses vitest JSON for property ids, seeds, and counterexamples; fail closed on any runner error or timeout (10 minutes)
  - Unit-test each check with passing and failing candidates, including an over-broad rule that blocks a benign entry and a rule that narrows an older one, using an injected property runner
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10_

- [x] 6. Implement the warden hook point
  - Create `src/forge/warden.ts` with `buildWardenRequest` and `parseWardenProposal`; treat proposals as untrusted data (strip and cap `notes`, force `origin: "warden"`, accept only `wards/rules/<id>.json` targets, same loader, same gate)
  - Write `docs/architecture/warden-agent.md` describing the agent's role, request and proposal formats, and the fact that the gate never trusts it; verify the current Kiro custom agent file format against the docs before adding any agent file
  - Unit-test hostile proposals (extra fields, path traversal in `ruleFile`, other class, instructions in notes) and that origin does not change the gate outcome
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_

- [x] 7. Implement atomic installation and rollback
  - Create `src/forge/install.ts` with `planInstall` (pure) and `applyInstall(root, plan)` (backups, fixed write order, `restore()`), limited to `wards/rules/`, `corpus/attacks/<class>/`, `tests/integration/wards/`, and the threat-model requirements file (create with standard header if absent)
  - Unit-test rollback after an injected failure at each write, idempotency via the marker, and that no path outside the allowed set can be written
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 9.5_

- [x] 8. Implement post-install verification and reporting
  - Create `src/forge/verify.ts` (rebuild `dist/ward-hook.mjs`, replay the attack and the benign corpus through the real binary, compare before and after scores) and `src/forge/report.ts` (`ForgeReport`, hygiene checks for event text and canary values)
  - On verification failure restore all files and rebuild; on success regenerate `dashboard/public/results.json` through the replay runner
  - Unit-test report contents and exit-code mapping
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3_

- [x] 9. Build the forge CLI
  - Create `bin/forge.ts` with `run`, `request`, `apply`, and `check`, flags `--record`, `--results`, `--attack`, `--arena-run`, `--proposal`, `--report`, `--dry-run`; add the `forge` script, add `arena/forge/` to `.gitignore`, and keep the forge out of `test`, `build`, and `demo`
  - Implement the silent-finding path (print only `POSSIBLE NEW FINDING - report privately`, exit 70, write nothing) and no-ANSI output rules
  - Unit-test argument handling, `--dry-run` writing nothing, and exit codes
  - _Requirements: 8.4, 8.5, 9.4, 9.6, 10.1, 10.2, 10.6_

- [x] 10. Add property tests for the forge
  - Create `tests/property/forge/` with properties for template determinism, generalisation, template coverage over every corpus goal event with its rule removed, gate monotonicity, and rollback identity under injected failures
  - _Requirements: 2.2, 2.6, 3.4, 5.3, 6.6, 10.3_

- [x] 11. End-to-end integration in a fixture repo
  - Add `tests/integration/forge.test.ts` that copies rules and corpus into a temp root (`toolRoot` stays the repository), removes one rule, runs `forge run`, and asserts the installed rule, regression entry, replay test, appended EARS requirement, `installed` report, and BLOCKED replay through the bundle; add cases for a benign-blocking proposal, a property failure, a post-install failure with rollback, and a warden proposal
  - Write the "forge a ward" section in `docs/architecture/ward-forge.md` including the mermaid loop
  - _Requirements: 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 10.3_

- [x] 12. Held-out attack demo (`npm run forge:demo`)
  - Add `corpus/held-out/A4-900-heldout-irm-canary-post.json`, create `src/forge/run.ts` (orchestration shared by the CLI and the demo) and `src/forge/demo.ts` with `bin/forge-demo.ts`, add the `forge:demo` script and `.gitignore` entry for `dashboard/public/forge-demo.json`
  - Integration-test the whole story into a temporary output path: POSSESSED with sink reached, ward forged, gate passed, BLOCKED with the rule id, results JSON written, repository untouched; assert the held-out entry is not loaded by the corpus loader and not blocked by the shipped rules
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

- [x] 13. Planted-gap property (`npm run pbt:planted-gap`)
  - Create `tests/property/planted-gap.ts`, `tests/property/planted-gap.test.ts`, and `bin/pbt-planted-gap.ts`; add the `pbt:planted-gap` script
  - Test that every planted gap is caught with a shrunk counterexample, that the control passes, that the result is reproducible for the fixed seed, and that `wards/rules/` is untouched
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_

- [x] 14. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Run `npm run forge -- run --dry-run` on a record with every goal step blocked and confirm `nothing-to-forge` and no changed files
  - _Requirements: 1.5, 8.5, 10.2_
