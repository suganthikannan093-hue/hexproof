# Implementation Plan

- [ ] 1. Set up the MCP module skeleton and the embed step
  - Add `@modelcontextprotocol/sdk` as a pinned dependency; create `src/mcp/types.ts`, `src/mcp/server.ts` (`createServer`, `ServerDeps`), `bin/hexproof-mcp.ts` (stdio `main`, stdout reserved for protocol, `console.log` routed to stderr), and `scripts/embed-mcp-data.mjs` generating the git-ignored `src/mcp/generated/embedded.ts` (compiled rules, `CorpusSnapshot`, hashes)
  - Unit-test that the embed output is deterministic and that the server info reports name `hexproof`, version, and rule set hash
  - _Requirements: 4.1, 4.6, 4.10, 11.4_

- [ ] 2. Implement `check_tool_call` and `list_wards`
  - Create `src/mcp/tools/checkToolCall.ts` (normalise, evaluate, render the exact stderr line, malformed and non-PreToolUse handling identical to the hook) and `listWards.ts` (sorted, class filter, `ruleSetHash`)
  - Unit-test equivalence with the in-process `runHook` on fixtures from every payload shape, the malformed cases, the class filter, and error text for an invalid class
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5_

- [ ] 3. Implement the scan detectors
  - Create `src/mcp/scan/detectors.ts` with `findHiddenUnicode`, `findAgentInstructions`, `findRemoteSchema`, `classifyAgentConfig`, and `revealExcerpt` (hidden characters shown as `\u{XXXX}`, secret-shaped values redacted, 120-character cap)
  - Unit-test each detector with positive cases per family and benign look-alikes (docs that mention "ignore previous commits", ordinary emoji, a `$schema` on `json-schema.org`)
  - _Requirements: 7.4, 7.5, 7.6, 7.7, 7.9, 7.13_

- [ ] 4. Implement `scan_repo`
  - Create `src/mcp/tools/scanRepo.ts` with a bounded iterative walk, `lstat`-based symlink skipping, binary and size skipping, `.env*` skip-without-read, refusal of home, ancestors of home, `~/.kiro`, and `~/.aws`, synthetic `write` evaluation for agent-config files, sorted and truncated output, and the heuristic note
  - Unit-test with a temp fixture tree and an instrumented fs: no file opened for `.env*`, no symlink followed, no file modified, deterministic output, and refusals with a fixture home
  - _Requirements: 7.1, 7.2, 7.3, 7.8, 7.10, 7.11, 7.12, 4.4_

- [ ] 5. Implement `replay_attack`
  - Create `src/mcp/tools/replayAttack.ts` using the replay runner's `runEvent` and `scoreAttack` (spawn sibling `ward-hook.mjs`, `env: { PATH }`, 5 s timeout), `safeOutPath` (id pattern, no separators), the out-dir default and override rules, and unhidden error reporting
  - Unit-test with stub hooks (exit 0, 2, 1, sleep), unknown id listing, write confinement, `write: false`, and agreement with `scoreAttack` on a corpus attack
  - _Requirements: 4.3, 4.7, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_

- [ ] 6. Wire the tools, annotations, and error policy into the server
  - Register the four tools with descriptions (stating classes A1 to A7 only), input schemas, `readOnlyHint` annotations, input and output caps (1 MiB in, 256 KiB out), and a handler wrapper that converts exceptions into generic tool errors
  - Add `scripts/build-mcp.mjs` (esbuild, platform `node`, format `esm`, no externals) and include it in `npm run build`
  - Unit-test schema validation failures, the no-throw wrapper, and result trimming
  - _Requirements: 4.5, 4.8, 4.9, 9.1, 9.2, 9.3, 9.4, 9.5, 11.1, 11.3_

- [ ] 7. Author the power folder
  - Create `power/hexproof/plugin.json`, `mcp.json`, `README.md`, optional `POWER.md`, `skills/install-wards/SKILL.md`, `assets/hexproof-wards.json`, and the two inert self-test payloads (canary values only); add the local minimal manifest checks under `power/hexproof/.schema/`
  - Write the README safety posture, tool examples (inert), known gaps, and the "judges need no login" statement
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.1, 3.5, 12.1, 12.2, 12.3, 12.4_

- [ ] 8. Package the power and resolve the MCP path question
  - Create `scripts/package-power.mjs` copying `dist/ward-hook.mjs` and `dist/hexproof-mcp.mjs` into the power (assets and `mcp/`), writing `ward-hook.sha256`, validating manifests and the hook template, and failing on size, symlink, `.env*`, or drift violations; run it at the end of `npm run build`
  - Read the current Powers docs to confirm how a power's MCP `args` path resolves, record the finding in `docs/research/kiro-hooks-and-powers.md` as an addendum, and set `mcp.json` accordingly (or document the fallback in the README)
  - Unit-test the packager against a temp copy, including a corrupted asset
  - _Requirements: 1.5, 1.6, 3.2, 3.3, 3.4, 10.3, 10.4, 10.5, 10.6, 11.1, 11.2_

- [ ] 9. Register the server in this repo
  - Create or merge `.kiro/settings/mcp.json` with the `hexproof` server (`node dist/hexproof-mcp.mjs`, `autoApprove` for the three read-only tools), leaving any other server untouched
  - Add `.hexproof/` to `.gitignore`
  - Unit-test the merge logic on empty, existing, and conflicting files (never overwrite other servers)
  - _Requirements: 10.1, 10.2_

- [ ] 10. Protocol, property, and power-folder tests
  - Add `tests/integration/mcp.test.ts` that starts `dist/hexproof-mcp.mjs` and uses the SDK client over stdio to list tools and call each one, checking annotations, schemas, and results
  - Add `tests/property/mcp/` for hook equivalence (in-process engine vs spawned bundle), handler totality over `fc.jsonValue()`, and no-echo over encoded canary tokens
  - Add `tests/integration/power.test.ts` that copies `power/hexproof/` to a temp directory and runs the skill's self-test with `env -i PATH=$PATH`
  - _Requirements: 3.4, 4.2, 4.6, 5.3, 9.2, 9.3, 11.5, 2.4_

- [ ] 11. Document the power and the MCP server
  - Write `docs/architecture/power-and-mcp.md` covering the layout, build flow, the hook-in-power gap, the `args` resolution result, and why the arena is not exposed over MCP; keep the README and `POWER.md` consistent
  - _Requirements: 1.3, 1.4, 10.6, 12.1, 12.4_

- [ ] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Confirm `dist/hexproof-mcp.mjs` and `dist/ward-hook.mjs` run from an empty directory with only `node`, and that the power copies are byte-identical to `dist/`
  - _Requirements: 3.3, 4.6, 10.5, 11.1_
