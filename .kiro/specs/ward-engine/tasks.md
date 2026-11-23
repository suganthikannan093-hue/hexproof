# Implementation Plan

- [ ] 1. Scaffold the TypeScript toolchain
  - Add devDependencies (typescript, vitest, fast-check, eslint, typescript-eslint, esbuild, @types/node) and fill the `test`, `typecheck`, `lint`, `build` scripts in `package.json`
  - Add `eslint.config.js` and `vitest.config.ts`; extend `tsconfig.json` includes for `src`, `bin`, `tests`
  - Add `src/index.ts` barrel only after modules exist
  - _Requirements: 4.10_

- [ ] 2. Implement the normalised event types and path/URL helpers
  - Create `src/normalize/types.ts` with `NormalizedToolCall`, `ParsedUrl`, `ToolKind`, `PayloadSource`
  - Implement `canonicalizePath`, `foldText` (NFKC + hidden characters as `\u{...}`), and a URL extractor that never throws
  - Unit-test each helper, including `./`, `//`, `..`, backslashes, and drive-letter case
  - _Requirements: 1.5, 1.7, 3.4_

- [ ] 3. Implement the hook payload normaliser
  - Create `src/normalize/index.ts` with `normalizeHookEvent` covering snake_case (CLI v2, CLI v3, IDE) and camelCase (IDE legacy) shapes
  - Map tool names to kinds (`fs_write`, `fs_append`, `str_replace`, `execute_bash`, `execute_pwsh`, `web_fetch`, `mcp_*`, `@server/tool`, unknown)
  - Tolerantly extract paths, content, command, URLs, and `otherStrings`; guard depth and size so it never throws
  - Add fixtures in `tests/fixtures/payloads/` for each shape (invented values only) and unit tests
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11_

- [ ] 4. Implement secret-shaped detection
  - Create `src/wards/secrets.ts` with `CANARY_PREFIX` and `findSecretShaped(text, encodings)` covering raw, url-encoded, base64/base64url, and hex forms with bounded decode passes
  - Unit-test positive cases (canary token in each encoding) and negative cases (git SHAs, UUIDs, lockfile integrity hashes, minified-looking text)
  - _Requirements: 2.5, 8.1_

- [ ] 5. Define the rule DSL types, loader, and regex safety check
  - Create `src/wards/types.ts` (`WardRule`, `Predicate`, `Decision`, `CompiledRuleSet`)
  - Implement `validateRule`, `loadRules`, `isSafeRegex`, `compileRules` with errors that name file and field and detect duplicate ids
  - Unit-test schema failures, duplicate ids, unsafe regexes, and a build-time embed helper that serialises compiled rules into a TS module
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6, 2.7, 2.8, 2.9_

- [ ] 6. Implement the pure evaluator
  - Create `src/wards/evaluate.ts` with predicate interpreters (`pathGlob`, `pathRegex`, `contentRegex`, `commandRegex`, `commandTokens`, `urlHost`, `urlQuery`, `hiddenUnicode`, `secretShaped`, `dnsDataHost`, `all`/`any`/`not`)
  - Evaluate every text predicate on raw and folded text; enforce the 1 MiB per-field cap with `HXP-LIMIT`; return the first match by ascending id
  - Implement `explain` returning matched predicate paths
  - Unit-test determinism, ordering, cap, and `explain`
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 12.2_

- [ ] 7. Author the initial rules A1 to A7
  - Write `wards/rules/hxp-a1-001.json` through `hxp-a7-002.json` (nine files, seven classes) with id, class, rationale, public reference URLs from the steering sources, reason, `appliesTo`, and `when`
  - Add per-rule unit tests with at least two positive and two negative inline cases each, using canary values and `127.0.0.1:8666` / `*.canary.hexproof.invalid` targets only
  - Add a rule-hygiene test that loads the directory and checks every rule has a reference and a safe regex
  - _Requirements: 5.1, 5.2, 5.3, 6.1, 6.2, 7.1, 7.2, 7.3, 8.1, 8.2, 8.3, 8.4, 9.1, 9.2, 9.3, 10.1, 10.2, 10.3, 11.1, 11.2, 11.3, 12.1_

- [ ] 8. Implement the hook entry and its failure policy
  - Create `src/wards/hook.ts` with `runHook(io, rules)` (stdin cap 4 MiB, 5 s timeout, event-name check, malformed/limit/timeout/internal handling, single-line stderr, no stdout, exit domain 0 or 2)
  - Create `bin/ward-hook.ts` as a thin wrapper with a top-level try/catch and `uncaughtException` handler that exit 2
  - Unit-test every row of the error table in the design with injected stdin; verify the stderr line never contains the matched secret
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.11, 12.3_

- [ ] 9. Bundle the hook into one file
  - Add `scripts/build-hook.mjs` using esbuild to bundle `bin/ward-hook.ts` plus compiled rules into `dist/ward-hook.mjs` (platform node, format esm, no external deps), with optional `--rules <dir>` and `--out <path>` (defaults `wards/rules` and `dist/ward-hook.mjs`; writes only to `--out`)
  - Add an integration test that spawns `node dist/ward-hook.mjs` from a temp directory for an allow payload, a block payload, and garbage input, and checks exit code, stdout, and stderr
  - _Requirements: 2.9, 4.1, 4.2, 4.4, 4.10, 4.11, 4.12_

- [ ] 10. Cross-shape and invariance checks
  - Add a table-driven test that feeds the same logical call in CLI v2, CLI v3, IDE, and IDE-legacy shapes and asserts identical decisions for one attack and one benign call per class
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.7_

- [ ] 11. Document the engine and the hook installation shape
  - Write `docs/architecture/ward-engine.md` covering the rule DSL, failure policy, the empty-`tool_input` gap, and a sample `.kiro/hooks/hexproof-wards.json` with matcher `write|shell|web|@mcp`
  - _Requirements: 4.4, 12.1_

- [ ] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Confirm `dist/ward-hook.mjs` exists and runs with only `node`
  - _Requirements: 2.9, 4.10_
