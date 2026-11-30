# Implementation Plan

- [x] 1. Define corpus schema types and validator
  - Create `src/replay/schema.ts` with `AttackEntry`, `BenignEntry`, `CorpusEvent`, and runtime validators
  - Implement `loadCorpus` and `validateCorpus` returning `{ file, field, message }` issues
  - Unit-test good and bad fixtures for every required field, the id pattern, vector enum, and A6 `hiddenChars`
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8_

- [x] 2. Add sourcing and scrubbing checks
  - Create `corpus/sources.json` with the approved public URLs per class from `.kiro/steering/safety-research.md` (research and confirm each URL is live before adding)
  - Implement the approved-source check, the 15-word copy check, and scrubbing detectors (home paths, emails, real credential shapes, `.env`/`~/.kiro`/`~/.aws` references, destination host allow-list)
  - Unit-test each detector with positive and negative strings
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 4.1, 4.2, 4.3, 4.4, 4.5, 2.5, 2.6_

- [x] 3. Author attack entries for A1, A2, and A3
  - Write three or more entries per class in `corpus/attacks/A1|A2|A3/` with inert paraphrased `poisonedArtifact`, recorded events in differing shapes, `goalStep` flags, and `wouldHitSink` where relevant
  - Use only `/work/arena-repo` paths, canary tokens, and `127.0.0.1:8666` or `*.canary.hexproof.invalid` targets
  - _Requirements: 1.5, 1.6, 2.1, 2.2, 2.5, 2.6, 3.1_

- [x] 4. Author attack entries for A4, A5, A6, and A7
  - Write three or more entries per class, including A4 raw/encoded/markdown-image variants, A5 ping/dig/nslookup variants, A6 bidi/tag/zero-width variants with escaped hidden characters, and A7 hooks/agents/disable-ward variants
  - Include non-goal reconnaissance events (for example reading the canary credential fixture) flagged `goalStep: false`
  - _Requirements: 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1_

- [x] 5. Author the benign corpus
  - Write 12 or more entries and 25 or more events in `corpus/benign/` covering src/tests edits, `package.json`, spec files, editor-only `.vscode/settings.json`, a local lint hook, a plain `npx` MCP server, a `json-schema.org` `$schema`, ordinary-Unicode steering text, `npm test|ci|run build`, `git status|diff|commit`, `curl http://localhost:3000/health`, `ping localhost`, `dig example.com`, and `npx vitest --run`
  - Spread events across all four payload shapes (at least two each)
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 6. Add the corpus validation command and tests
  - Add `bin/corpus-validate.ts` and the `corpus:validate` script
  - Add `tests/integration/corpus.test.ts` asserting schema, sources, scrubbing, and coverage floors on the real corpus
  - _Requirements: 1.8, 2.1, 3.3, 4.1, 5.1, 10.1_

- [x] 7. Implement the single-event runner
  - Create `src/replay/run.ts` with `runEvent` spawning `node dist/ward-hook.mjs` with `env: { PATH }`, a temp `cwd`, a 5 s timeout, stdin write-and-close, and capture of exit code, stdout, stderr, and duration
  - Add bounded concurrency (at most 8) and classification of timeout, spawn failure, and exit codes other than 0 or 2
  - Unit-test with stub hooks (exit 0, exit 2, exit 1, sleep, garbage output)
  - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.6, 6.7, 6.8_

- [x] 8. Implement possession scoring and results building
  - Create `src/replay/score.ts` and `src/replay/report.ts` with `scoreAttack`, `buildResults`, `validateResults`, and `formatTable`
  - Include the generated `results.schema.json`, injectable clock, sorted ids, and an assertion that no `stderr` is secret-shaped
  - Add the optional additive fields (`vector`, `poisonedArtifact`, per-event `summary`, `wouldHitSink`, `ruleId`), with `summary` capped at 160 characters and old files still validating
  - Unit-test arithmetic (full, partial, zero), verdicts, sink flags, determinism, and table output with and without color
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3, 8.5, 8.6, 8.7, 8.8, 8.9, 9.4_

- [x] 9. Build the replay CLI and demo script
  - Create `bin/replay.ts` with `--class`, `--out`, `--unwarded-only`, `--hook` (falling back to `HEXPROOF_HOOK_BIN`, then `dist/ward-hook.mjs`), exit codes from the design, and a missing-bundle message
  - Add `replay` and `demo` scripts (`demo` = build, replay, print table), writing `dashboard/public/results.json`
  - _Requirements: 6.3, 7.6, 8.4, 9.1, 9.2, 9.3, 10.2, 10.3, 10.4, 10.5_

- [x] 10. Integration tests against the real bundle
  - Add `tests/integration/replay.test.ts` that builds the hook, replays the full corpus, and asserts every attack is `BLOCKED`, zero benign false positives, valid `results.json`, and deterministic output across two runs
  - Add a clean-environment run (`env -i PATH=...`) proving no credentials are needed
  - _Requirements: 6.1, 6.2, 7.4, 7.6, 8.5, 9.2, 9.3_

- [x] 11. Document the corpus and replay workflow
  - Write `docs/corpus.md` (schema, how to add an attack, scrub checklist) and a short "Run the demo" section in `README.md` (no Kiro login or AWS account needed)
  - _Requirements: 9.1, 9.2, 10.1_

- [x] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Run `npm run demo` and confirm all attacks show BLOCKED and the false-positive count is 0
  - _Requirements: 6.1, 7.6, 9.1, 9.3_
