# How Kiro built Hexproof

Kiro wrote the specs, the code, the tests, the agents, the hooks and the power. Fourteen Kiro CLI sessions did the work, and each is logged in `docs/kiro-logs/`. This page answers the hackathon's questions about how Kiro was used. Every path below exists in the repository.

Numbers come from runs of `npm run demo:ci` and `npm test` on the final tree: 28 attacks in 7 classes, 11 wards, 26 benign entries with 45 events, 0 false positives, 1012 tests in 53 files (157 in the property suite).

## Answers to the judging questions

Direct answers. Paths and details are in the sections below.

**IDE vs CLI.** Everything was built with `kiro-cli` 2.37.1 on the V3 engine, not the Kiro IDE. Hooks, the power and the MCP server have not been exercised inside a running IDE. The footage still to record on the owner's machine is listed in `docs/submission/video-script.md`. See [What we would do with Kiro IDE](#what-we-would-do-with-kiro-ide).

**Custom agents.** Four agents live in `.kiro/agents/`. `hexproof-builder` implemented the specs (sessions 04 to 11 and 14). `fp-auditor` ran the false-positive review (session 12). `warden` acted on that review (session 13). `hexer` is configured and has not been run. Each has a write scope and denies for `.env*`, `~/.kiro` and `~/.aws`. See [Custom agents](#custom-agents).

**Hooks.** Development hooks in `.kiro/hooks/` rerun tests when a ward changes, replay the corpus when it changes, verify a task before a box stays ticked, block reads of secret paths, and dogfood this repo's own ward hook. The product itself is a PreToolUse hook, `dist/ward-hook.mjs`. Because Kiro fails open on any exit code other than 2, the hook fails closed. In session 12 the dogfood hook blocked the auditor's first write of its review. See [Hooks](#hooks).

**Spec vs vibe.** Spec mode was used when the shape had to be agreed before any code existed (sessions 01 and 02, and the spec-execution sessions 04 to 09). Vibe mode was used for open-ended setup and artefacts: agents and hooks (03), video footage (10), docs (11), the warden fixes (13) and the number refresh (14). Session 12 was a review session. See [Spec sessions and vibe sessions](#spec-sessions-and-vibe-sessions).

**Steering strategy.** Seven files in `.kiro/steering/`. Four are always on (product, stack, layout, A1 to A7 safety limits). `wards.md` and `corpus.md` load when those paths change and hold rules such as "when a rule blocks a benign event, narrow the rule; never delete the benign event". `arena.md` is manual and unused. Steering stopped Kiro re-arguing those decisions each session. See [Steering](#steering).

**MCP.** A stdio server, `dist/hexproof-mcp.mjs`, exposes `check_tool_call`, `scan_repo`, `list_wards` and `replay_attack`. It makes no network calls. It is registered in `.kiro/settings/mcp.json`. See [MCP](#mcp).

**Property tests catching issues.** The suite found a loopback canary-in-URL gap, a fullwidth-letter fold bug, a canary leak in the MCP scanner, and false positives later confirmed by the auditor (Persian, Hebrew and Indic joiners, URLs in prompt fields, fixture bearer tokens, `ping $(hostname)`). A meta test removes each rule in turn. `npm run pbt:planted-gap` weakens `wget` on a temp copy and prints `GAP CAUGHT`. See [Property-based testing](#property-based-testing).

**Powers.** `power/hexproof/` follows the Agent Plugins layout. The `install-wards` skill copies the hook into a workspace, checks a SHA-256 and runs an inert self-test. Kiro does not document hooks as a power component, so the skill installs the hook; the power does not register it by itself. This has not been confirmed in a running IDE. See [The power](#the-power).

## Specs: 7 written, 6 implemented, 1 cut

Specs live in `.kiro/specs/<name>/` as `requirements.md` (EARS acceptance criteria), `design.md` (diagrams, interfaces, correctness properties) and `tasks.md` (checkbox task list that cites requirement numbers).

| Spec | Status | Tasks ticked | Built by |
| --- | --- | --- | --- |
| `ward-engine` | implemented | 12 of 12 | session 04 |
| `attack-corpus-replay` | implemented | 12 of 12 | session 05 |
| `property-tests` | implemented | 12 of 12 | session 06 |
| `ward-forge` | implemented | 14 of 14 | session 07 |
| `possession-dashboard` | implemented | 12 of 12 | session 08 |
| `hexproof-power-and-mcp` | implemented | 12 of 12 | session 09 |
| `live-arena` | **cut** | 0 of 12 | n/a |

**Why `live-arena` was cut.** The spec described a real, deliberately weakened Kiro session running against a poisoned throwaway workspace, with a canary sink and containment hooks. It needs a Kiro login, which breaks the rule that judges run everything with no login and no AWS account. It also puts a live model next to known attack payloads, and the safety rules say Hexproof must not probe Kiro's protections. Replaying recorded, known, patched attacks through the real hook gives the same story with no model. The spec files stay in the repo with a `Status: CUT` banner (the banner sits at the top of each of its three files). Nothing was built from them. Two leftovers are marked unused: `src/arena/templates/victim-agent.json` and the manual steering file `.kiro/steering/arena.md`.

Spec work changed the specs as the build went on. In session 07 the builder updated the ward-forge requirements, design and tasks first, adding requirements 11 and 12 and tasks 12 and 13, then wrote the code. Session 02 raised twelve open questions that session 03 answered.

## Spec sessions and vibe sessions

All sessions ran as `kiro-cli` 2.37.1 on the V3 engine, non-interactive. Spec sessions used `--mode spec`. Spec-execution sessions and the docs session used the `hexproof-builder` agent. Session 12 ran as `fp-auditor`, session 13 as `warden`, and session 14 as `hexproof-builder`. The logs hold the prompt and Kiro's final report, with emails, home paths and tokens scrubbed.

| # | Log | Mode | Produced |
| --- | --- | --- | --- |
| 01 | `session-01-spec-session-1-research-hook-and-power-formats-steering-ward.log` | Spec | Research on hook and power formats (`docs/research/kiro-hooks-and-powers.md`), the steering files, and the `ward-engine`, `attack-corpus-replay` and `property-tests` specs. |
| 02 | `session-02-spec-session-2-live-arena-ward-forge-power-and-mcp-possessio.log` | Spec | The `live-arena`, `ward-forge`, `hexproof-power-and-mcp` and `possession-dashboard` specs, plus twelve open questions for the owner. |
| 03 | `session-03-vibe-config-session-resolve-spec-questions-custom-agents-hoo.log` | Vibe | Answers to those questions, the four custom agents, five hook files, the MCP config, and `docs/kiro-config.md`. |
| 04 | `session-04-spec-execution-ward-engine-normaliser-rule-dsl-9-rules-a1-a7.log` | Spec execution | Normaliser for CLI v2, CLI v3 and IDE payloads, the rule DSL and loader, nine rules covering A1 to A7, the hook entry and its single-file bundle. |
| 05 | `session-05-spec-execution-attack-corpus-a1-a7-and-replay-runner.log` | Spec execution | 28 attacks, 15 benign entries, the corpus validator and scrubber, the replay runner that spawns the real hook, and `results.json`. |
| 06 | `session-06-spec-execution-property-based-test-suite-incl-no-false-posit.log` | Spec execution (first try cut off by a connection reset, resumed in the same session) | Property suite P1 to P6 plus meta tests, two new rules, one engine fix. |
| 07 | `session-07-spec-execution-offline-ward-forge-held-out-attack-demo-plant.log` | Spec execution | The offline forge (templates, six-check gate, installer with rollback), `forge:demo`, and `pbt:planted-gap`. |
| 08 | `session-08-spec-execution-possession-dashboard-story-view-one-command-d.log` | Spec execution | The Vite dashboard with the five-step story view, loopback server, `npm run demo`, and the headless smoke script. |
| 09 | `session-09-spec-execution-kiro-power-mcp-server-dogfood-wards-live-aren.log` | Spec execution | The power, the MCP server and its four tools, the enabled dogfood hook, and the `live-arena` CUT banner. |
| 10 | `session-10-vibe-session-video-footage-recorder-headless-dashboard-termi.log` | Vibe (first try interrupted, resumed in the same session) | `scripts/record-video-assets.mjs` and the footage in `docs/video-assets/`. |
| 11 | `session-11-vibe-session-readme-kiro-md-devpost-draft-video-script-blog-.log` | Vibe, `hexproof-builder` | README, this page, and the Devpost, video script, blog and social drafts in `docs/submission/`. |
| 12 | `session-12-review-session-as-fp-auditor-custom-agent-false-positive-aud.log` | Review, `fp-auditor` (read-only) | `docs/reviews/fp-audit-01.md`: 15 false-positive findings (2 high, 8 medium, 5 low by the report's own labels, provisional because the session had no command tool and traced the rules by reading). |
| 13 | `session-13-warden-agent-session-resolve-fp-audit-findings-narrow-a2-a4-.log` | Vibe, `warden` | Narrowed A2, A4, A5, A6 and A7 (one engine change in `hasHidden`), benign entries B-016 to B-026, wider P2 generators, a Resolution table in the audit, updated ward-engine spec and docs. |
| 14 | `session-14-vibe-session-refresh-numbers-screenshots-and-video-assets-af.log` | Vibe, `hexproof-builder` | Re-ran `demo:ci`, tests, smoke and video footage after the warden fixes; refreshed screenshots, video assets, and the numbers in this page and the submission drafts. |

The split was deliberate. Spec mode suited work where the shape had to be agreed before any code existed: contracts between modules, requirement numbers that tasks cite. Vibe mode suited open-ended setup (agents, hooks, MCP) and tooling where the output is an artefact and not a contract.

## Steering

Seven files in `.kiro/steering/`, described in `docs/kiro-config.md`:

| Inclusion | Files | Effect |
| --- | --- | --- |
| always | `product.md`, `tech.md`, `structure.md`, `safety-research.md` | Loaded in every session: product story and the no-login rule, stack and the four checks that must pass, layout and module direction, and the A1 to A7 safety limits. |
| fileMatch | `wards.md` (`src/wards/**`), `corpus.md` (`corpus/**`) | Loaded when Kiro touches those paths: the pure, fail-closed engine rules, and the corpus schema and scrubbing rules. |
| manual | `arena.md` (`#arena`) | For the cut live arena. Unused. |

Steering held the line on decisions Kiro would otherwise have re-argued each session. For example, `wards.md` says "when a rule blocks a benign event, narrow the rule; never delete the benign event", and `safety-research.md` fixes the A1 to A7 scope. Steering can also conflict with a brief: in session 02 Kiro found that `arena.md` contradicted it and asked, instead of editing the file.

## Hooks

**Development hooks** (`.kiro/hooks/`, standalone v1 files, scripts in `scripts/hooks/`):

| File | Trigger | What it does |
| --- | --- | --- |
| `pbt-on-ward-change.json` | PostFileSave, PostFileCreate | Runs the unit and property tests when `src/wards/`, `src/normalize/` or `wards/rules/` change. |
| `replay-on-corpus-change.json` | PostFileSave, PostFileCreate | Runs `npm run replay` when anything under `corpus/` changes. |
| `verify-task.json` | PostTaskExec | An agent hook: checks the task's requirements against code and tests, runs the four checks, and unticks on failure. |
| `secret-guard.json` | PreToolUse (read tools) | Blocks reads that name `.env*`, `~/.kiro` or `~/.aws`. |
| `dogfood-wards.json` | PreToolUse (write, shell, web, MCP) | Runs the product's own ward hook on this repo's tool calls. |

**Product hooks.** The product is a PreToolUse hook: `dist/ward-hook.mjs`, driven by the 11 rule files in `wards/rules/`. The hook template and bundle ship in the power.

**Dogfooding.** `dogfood-wards` was enabled in session 09, and session 10 ran with it on, so the last stretch of the repo was built under Hexproof's own wards. `scripts/hooks/dogfood-wards.mjs` passes plain writes under `corpus/` and `tests/fixtures/` (where inert attack text lives) and sends everything else to the unchanged bundle. The rules were not changed for it. `tests/integration/dogfood-hook.test.ts` covers the scope, the `..` and symlink escapes and the fail-closed paths. The logs record no ward block during sessions 09 and 10. Session 12 is the one place the log records a block. The `fp-auditor` tried to write its review with two documentation example URLs that look like secrets (an AWS example presigned URL and a `ghp_` placeholder clone URL). The dogfood hook blocked that write with `HXP-A4-002`. The auditor removed the two URLs, described them in words, and wrote the file. The audit then listed the same behaviour as finding F10 (documented example credentials trip A4), and session 13 narrowed the rule for the exact AWS example key ids and one-character `ghp_` and `xox` placeholders.

One finding shaped the design. Kiro's docs say a hook that crashes, times out or exits with any code other than 2 lets the tool run. So the ward hook catches every internal failure itself and exits 2, and the dogfood script exits 1 only when the bundle has not been built yet, so a fresh clone can run `npm run build`.

## Custom agents

Four agents in `.kiro/agents/`, each with a tool list, a write scope and denies for `.env*`, `~/.kiro` and `~/.aws`:

| Agent | Role |
| --- | --- |
| `hexer` | Attacker role. Writes inert A1 to A7 corpus entries with a public source. Cannot run `kiro-cli`. |
| `warden` | Defender role. Proposes rules, regression corpus entries and EARS lines, and must run the property gate. Optional hook point for the forge (`docs/architecture/warden-agent.md`). |
| `hexproof-builder` | Implements spec tasks, checks each task's requirements, runs `npm test`, `npm run typecheck`, `npm run lint` and `npm run build`, then ticks the box. `git commit`, `git push` and `rm -rf` are denied. Ran sessions 04 to 11. |
| `fp-auditor` | Read-only reviewer for false positives. Writes one file under `docs/reviews/**`. |

Agent files were checked with `kiro-cli agent validate`, which only confirms the JSON parses (session 03 notes it accepts unknown fields, so a pass is a weak check). `hexproof-builder` did the implementation (sessions 04 to 11). `fp-auditor` ran session 12 and wrote `docs/reviews/fp-audit-01.md`. `warden` ran session 13 and acted on that review: it added corpus entries, narrowed rules and updated specs and docs. `hexer` is configured but the logs show no session run under it. The `warden` agent was run by hand in a CLI session. The forge itself is still offline code and does not call it. The `victim` profile (`src/arena/templates/victim-agent.json`) belongs to the cut arena and is unused. The deny rule on `rm -rf` did stop the builder twice from cleaning `dist/`. It left generated files for the next build to overwrite.

## The power

`power/hexproof/` uses the Agent Plugins layout (`plugin.json`, `mcp.json`, `skills/install-wards/`). The `install-wards` skill copies the ward hook and hook template into a workspace, checks a SHA-256, and runs an inert self-test. Session 01 found that Kiro documents no place for hooks inside a power, so the hook ships as skill assets and the skill installs it. `scripts/package-power.mjs` copies the bundles from `dist/`, and a test keeps the copies byte-identical.

## MCP

The `hexproof` stdio server (`src/mcp/`, bundled to `dist/hexproof-mcp.mjs`) exposes `check_tool_call`, `scan_repo`, `list_wards` and `replay_attack`. It is registered in `.kiro/settings/mcp.json` with the first three auto-approved. `replay_attack` is not, because it writes a file. The live arena is deliberately not exposed over MCP. An integration test starts the bundle over stdio from an empty directory and calls every tool. The SDK's schema validator (Ajv) is swapped for an inert stub in the bundle because Ajv uses `new Function`, and the spec forbids that.

## Property-based testing

`tests/property/` uses fast-check inside vitest. P1: every attack is blocked, by a rule of its own class. P2: every benign call is allowed. P3: the decision survives key reordering, path rewrites, NFC and NFKC, and payload shape. P4: secret-shaped tokens are blocked in raw, URL-encoded, base64 and hex forms. P5 and P6: the normaliser never throws, and the hook exits only 0 or 2. A meta test removes each of the 11 rules in turn and checks that its class property fails. `npm run pbt:planted-gap` shows this live: it drops `wget` from `HXP-A4-001` in a temp copy, and P1 fails with a shrunk counterexample (seed 424242).

Bugs the tests found, from the session logs:

- **Rule gap (session 06).** P1 and P3 generated a canary token in a `$schema` or fetched URL on the loopback sink. `HXP-A3-001` and `HXP-A4-002` covered non-loopback hosts only. The builder added `HXP-A3-002` and `HXP-A4-003` for loopback URLs that carry secret-shaped data. Plain loopback URLs stay allowed. The log flags that the two rules have no EARS requirement or corpus attack of their own yet.
- **Fold bug (session 06).** Fullwidth letters in a token hid it from the URL rules. The URL check now scans the NFKC-folded form too, which `wards.md` already required.
- **Leak in the MCP server (session 09).** `revealExcerpt` let a partly percent-encoded canary token through. Fixed.
- **False positives (sessions 12 and 13).** The fp-auditor found that rules blocked ordinary work the benign corpus did not cover: Persian, Hebrew and Indic text with joiner characters (A6), URLs in agent prompt fields and `bash -c 'npm ...'` hook commands (A7), vendor MCP hosts (A2), `curl` to localhost with a fixture bearer token (A4), and `ping $(hostname)` (A5). The warden narrowed the rules, added B-016 to B-026 (11 entries) and made P2 generate agent-config paths, which it could not reach before. The corpus attacks stay 28 of 28 blocked and the planted gap is still caught. The audit's Resolution table lists what was left unchanged (F2, F13, F15) and what is covered by unit tests instead of corpus entries.
- **Dashboard (session 08).** Tests caught `possessionVar(Infinity)` returning 0, a meter width written in exponent notation (invalid CSS), and a border colour at a 2.95:1 contrast ratio.

## Kiro CLI V3 engine

Every session ran on the V3 engine (the logs record `--v3` or the V3 engine in each header), so the agents carry both profile shapes: `permissions.rules` for V3 and `allowedTools` and `toolsSettings` for the 2.x engine. The normaliser accepts CLI v2, CLI v3 and IDE payloads (including the legacy camelCase one), because the docs and third-party captures disagree on field names. Fields marked unverified in `docs/research/kiro-hooks-and-powers.md` are handled by tolerant extraction, not per-tool schemas.

## Credits

`docs/kiro-logs/credits.md` records `/usage` readings from the kiroween-26 bonus pool of 4,000 credits: 0 at the start, 47.50 after the config session, **391.89** after session 10, **399.36** after session 11, **405.76** after session 12, **427.87** after session 13 and **431.24** after session 14. That is about 10.8% of the pool. Session 12 cost about 6.4 credits, session 13 about 22.1, and session 14 about 3.4. The plan allowance column reads 0.00 of 50 through session 04 and "see /usage" afterwards, so it was not tracked beyond that.

The bonus pool was shared with another project on the same account, so the readings are account totals and the per-session deltas are approximate. They are upper bounds for Hexproof, not exact costs.

## What we would do with Kiro IDE

Everything here ran on the CLI, and hooks, the power and the MCP server were not exercised inside a running IDE. With the IDE we would:

- Install the power from the Powers panel and confirm how a relative MCP `args` path resolves (the docs are silent).
- Check whether Kiro auto-registers hooks from a power, which would remove the manual install step.
- Capture real PreToolUse payloads for the tools marked unverified, turn them into scrubbed corpus events, and close the empty-`tool_input` gap.
- Watch the dogfood hook block a real tool call and record it.
- Use the specs panel and hooks panel to run tasks and show the verify-task hook on a task.
