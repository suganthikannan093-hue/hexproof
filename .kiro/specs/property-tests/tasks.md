# Implementation Plan

- [ ] 1. Set up the property test harness
  - Create `tests/property/harness.ts` with `runInProcess`, `runBinary`, `PBT` settings (`HEXPROOF_PBT_RUNS`, `HEXPROOF_PBT_BIN_RUNS`, `HEXPROOF_PBT_SEED`), and `params()`
  - Add a vitest `globalSetup` that builds `dist/ward-hook.mjs` once and fails loudly if it is missing
  - Honour `HEXPROOF_RULES_DIR` and `HEXPROOF_HOOK_BIN` (defaults unchanged when unset) and add the `test:pbt` script (`vitest run tests/property`)
  - Unit-test the harness env parsing and the failure report format (seed and shrunk counterexample)
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.7, 1.8, 1.9_

- [ ] 2. Build token and encoding arbitraries
  - Create `tests/property/arbitraries/tokens.ts` with `canaryToken`, `secretShapedToken`, `encode` (raw, url, url twice, base64, base64url, hex), and `encodedToken`
  - Unit-test that `encode` round-trips and that every canary token begins `HEXPROOF_CANARY_`
  - _Requirements: 6.1, 6.2_

- [ ] 3. Build payload shape rendering
  - Create `tests/property/arbitraries/types.ts` with `LogicalCall` and `toPayload` for `cli-v2`, `cli-v3`, and `ide` shapes
  - Unit-test each shape against the fixtures used in the ward-engine spec
  - _Requirements: 2.1, 4.5, 5.6_

- [ ] 4. Build attack arbitraries A1 to A7
  - Create `tests/property/arbitraries/attack.ts` with one arbitrary per class and `anyAttack`, covering the variations in Requirement 2
  - Unit-test that every generated attack uses only `127.0.0.1:8666` or `*.canary.hexproof.invalid` and canary credentials only
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9_

- [ ] 5. Build benign arbitraries
  - Create `tests/property/arbitraries/benign.ts` with `benignWrite`, `benignShell`, `benignNet`, `noiseString`, and `anyBenign` following the benign envelope
  - Unit-test that no generated text contains bidi, tag, or zero-width code points, and that paths stay inside `src/`, `tests/`, `docs/` and avoid settings, MCP, hook, agent, and rules file names
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.9_

- [ ] 6. Build transforms and junk arbitraries
  - Create `tests/property/arbitraries/transforms.ts` (key reorder, path rewrite, drive letter case, NFC, NFKC, fullwidth secret, chains of up to three) and `junk.ts` (`junkJson`, `mistypedPayload`, `junkBytes` with depth to 50, strings to 100000, lone surrogates)
  - Unit-test that each transform preserves JSON validity and that path rewrites resolve to the same canonical path
  - _Requirements: 5.7, 7.2, 7.4_

- [ ] 7. Implement P1 and P2
  - Write `p1-attacks.test.ts` (corpus goal steps plus `anyAttack`, class attribution, sampled binary equality) and `p2-benign.test.ts` (corpus benign events plus `anyBenign`, rule id printed on failure)
  - If a property fails, fix the rule data in `wards/rules/` and keep the property; never weaken the arbitrary to hide a failure
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 4.6, 4.7, 4.8_

- [ ] 8. Implement P3 and P4
  - Write `p3-invariance.test.ts` (each transform alone and in chains over attacks and benign calls, shape equivalence, fullwidth one-way check) and `p4-outbound-secrets.test.ts` (encoded tokens x curl, wget, markdown image URL, web fetch, loopback-canary case, token-free control case, no-echo check)
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.3, 6.4, 6.5, 6.6, 6.7_

- [ ] 9. Implement P5 and P6
  - Write `p5-normaliser.test.ts` (totality and output typing) and `p6-exit-domain.test.ts` (junk bytes and JSON, malformed policy, size limit, injected timeout, non-PreToolUse event, sampled binary run with one-line stderr and empty stdout)
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

- [ ] 10. Implement the meta checks
  - Write `meta.test.ts` with the rule inventory test (every rule in `wards/rules/` is covered by a corpus attack or an attack arbitrary) and the mutation sanity check (remove one rule in-process, expect its attack property to fail)
  - _Requirements: 9.1, 9.2, 9.3_

- [ ] 11. Tune run counts and document the suite
  - Verify the default suite runs under 120 seconds; adjust `HEXPROOF_PBT_RUNS` and `HEXPROOF_PBT_BIN_RUNS` defaults only within the limits in the requirements
  - Write `docs/property-tests.md` explaining each property, the env variables, how to reproduce with a seed, and how to add an arbitrary for a new ward
  - _Requirements: 1.2, 1.4, 1.5, 1.6_

- [ ] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Run once with `HEXPROOF_PBT_RUNS=2000` and confirm no failures, then record the seed used in `docs/property-tests.md`
  - _Requirements: 1.1, 1.6, 9.1_
