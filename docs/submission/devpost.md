# Devpost draft: Hexproof

DRAFT for the Kiroween 2026 hackathon. Not submitted.

## Title

Hexproof

## Tagline

Every jailbreak becomes a ward.

**Who it's for.** Teams that run AI coding agents on untrusted repositories — a cloned issue, a vendor sample, a student submission, or any tree the agent did not write itself.

## Category

Frankenstein.

**Why it fits "Bring together seemingly incompatible elements".** Hexproof stitches together parts that normally pull in opposite directions:

- A red-team harness that replays real prompt-injection attacks (nondeterministic by nature) feeding a policy engine that uses no model, clock, randomness or network.
- Rules that are plain JSON data, produced by a forge, and then judged by property-based tests that try to break them.
- A security tool shipped as a Kiro power, an MCP server and a PreToolUse hook, with a retro Halloween dashboard on top of serious AppSec.

The incompatible pair at the centre is the attack side, which is open-ended and adversarial, and the defence side, which must be deterministic and false-positive free.

## Inspiration

Agent attacks that were fixed in 2025 (trust-all settings, MCP config injection, remote `$schema` exfiltration, DNS exfiltration, hidden-Unicode rules files) are still how a poisoned repo reaches an agent running on autopilot. Vendor patches fix the product. They do not protect the next agent or the next config file. We wanted the opposite loop: when an attack pattern is documented, turn it straight into a check that runs before the tool call.

## What it does

1. Takes a recorded, known, already-patched attack (classes A1 to A7, inert canary data only).
2. Replays its tool calls with no ward and shows the possession meter hit 100%, with the canary reached.
3. Forges a ward offline: a JSON rule for a Kiro PreToolUse hook, a regression test and an EARS requirement. A six-check gate must pass: schema, allow-list, coverage, monotonic, benign corpus, property suite.
4. Replays the same call through the real bundled hook: exit 2 and `HEXPROOF BLOCKED [HXP-A4-001] ...`, possession 0%.
5. Runs property tests that show the ward set has no false positives on the benign corpus, and that a planted gap (a rule weakened on purpose) is caught.

Final numbers from `npm run demo:ci` and `npm test`: 28 attacks, 7 classes, 11 wards, 28 blocked, 26 benign entries (45 events) with 0 false positives, 1012 tests passing (157 property tests).

It ships as a Kiro power with an `install-wards` skill and an MCP server (`check_tool_call`, `scan_repo`, `list_wards`, `replay_attack`). Judges run it with `npm install && npm run demo`, no Kiro login, no AWS account and no network.

## How we built it

Kiro built it across fourteen CLI sessions on the V3 engine. Spec sessions wrote steering and seven specs. Spec-execution sessions ran a custom `hexproof-builder` agent through each `tasks.md`, ticking a task only after `npm test`, typecheck, lint and build passed. The ward engine is a pure function over a normalised event and JSON rules, bundled by esbuild into one file with no runtime dependencies. Fast-check property tests gate every rule. The dashboard is Vite and vanilla TypeScript and reads only `results.json`. After the build, a read-only `fp-auditor` agent reviewed the wards for false positives (15 findings in `docs/reviews/fp-audit-01.md`) and a `warden` agent narrowed the rules, added 11 benign entries and widened the property generators. See `docs/KIRO.md` for the full account.

## Challenges

- **Kiro hooks fail open.** Any exit code other than 2 lets the tool run, so the hook catches every failure itself and exits 2.
- **Payload shapes differ** between CLI v2, CLI v3 and the IDE, and several are only documented by third-party captures. The normaliser extracts fields tolerantly.
- **Matching evasions.** Secrets in URL-encoded, base64 and hex forms, and fullwidth letters, had to be caught without blocking ordinary work. The property suite found two rule gaps we had not written a test for.
- **Scope discipline.** The live arena, a real weakened agent run, was cut. It needed a login and put a live model next to attack payloads. Replays of recorded attacks tell the same story.
- **A spec conflict.** Two specs disagreed about loopback URLs. The builder added two narrow rules and flagged the conflict for review instead of editing either spec.

## Accomplishments

- A false-positive guarantee that is tested, not claimed: 45 benign events across 26 workflows, all allowed. Eleven of those workflows came from an independent audit by a Kiro custom agent, and the rules were narrowed until they passed.
- A mutation check: remove any one of the 11 rules and the property for its class fails.
- A planted-gap demo that fails on purpose and says `GAP CAUGHT`.
- A demo that runs from a clean clone with no login.
- Every attack cites a public source and uses only canary values.

## What we learned

- Specs with numbered EARS requirements gave the builder something to check each task against, so "done" meant evidence.
- Steering files with hard limits (A1 to A7 only, no real secrets) kept fourteen sessions inside one scope.
- Property tests found rule gaps that hand-written cases did not.
- A reviewer agent with no command tool still found false positives by reading the rules, and the dogfood hook blocked its own review file because it quoted secret-shaped example URLs. That block became finding F10.
- A hook that must not be fooled needs a fail-closed design, because the host fails open.

## What's next

- Run the hook, power install and MCP server inside Kiro IDE and fix what the docs left unclear.
- Capture real PreToolUse payloads, scrub them, and add them to the corpus.
- Cover the known gaps: DNS data split across short labels, bare hosts, empty `tool_input`, and the low-severity audit findings left open (F2, F13, F15).
- Give the two property-driven rules (`HXP-A3-002`, `HXP-A4-003`) their own EARS requirements and corpus attacks.

## How Kiro was used

| Feature | Kiro feature | Evidence file path |
| --- | --- | --- |
| Product scope, stack, layout, safety limits | Steering, always | `.kiro/steering/product.md`, `tech.md`, `structure.md`, `safety-research.md` |
| Ward engine and corpus rules | Steering, fileMatch | `.kiro/steering/wards.md`, `.kiro/steering/corpus.md` |
| Seven specs with EARS requirements, designs and tasks | Spec mode | `.kiro/specs/*/requirements.md`, `design.md`, `tasks.md`; logs `docs/kiro-logs/session-01-*.log`, `session-02-*.log` |
| Ward engine, corpus and replay, property tests, forge, dashboard, power and MCP | Spec execution with a custom agent | `docs/kiro-logs/session-04-*.log` to `session-09-*.log` |
| Config of agents, hooks, MCP; video footage tooling; docs | Vibe sessions | `docs/kiro-logs/session-03-*.log`, `session-10-*.log`, `session-11-*.log` |
| Builder, attacker, defender and reviewer roles | Custom agents | `.kiro/agents/hexproof-builder.json`, `hexer.json`, `warden.json`, `fp-auditor.json` |
| False-positive review of the wards, run as the `fp-auditor` custom agent (read-only) | Custom agent, review session | `.kiro/agents/fp-auditor.json`, `docs/kiro-logs/session-12-*.log`, `docs/reviews/fp-audit-01.md` |
| Fixes for the audit: narrowed rules, benign entries B-016 to B-026, wider P2 generators, run as the `warden` custom agent | Custom agent, vibe session | `.kiro/agents/warden.json`, `docs/kiro-logs/session-13-*.log`, `docs/reviews/fp-audit-01.md` (Resolution table), `corpus/benign/`, `tests/property/arbitraries/benign.ts` |
| Tests on ward change, replay on corpus change, task verification | Hooks (file and task triggers) | `.kiro/hooks/pbt-on-ward-change.json`, `replay-on-corpus-change.json`, `verify-task.json` |
| Blocking reads of secret paths while building | Hooks (PreToolUse) | `.kiro/hooks/secret-guard.json`, `scripts/hooks/secret-guard.mjs` |
| The product's own wards on the build, which blocked the auditor's first write of its review (HXP-A4-002) | Hooks (PreToolUse), dogfooding | `.kiro/hooks/dogfood-wards.json`, `scripts/hooks/dogfood-wards.mjs`, `tests/integration/dogfood-hook.test.ts`, `docs/kiro-logs/session-12-*.log`, finding F10 in `docs/reviews/fp-audit-01.md` |
| The wards themselves | PreToolUse hook output (exit 2 plus stderr) | `bin/ward-hook.ts`, `src/wards/`, `wards/rules/*.json`, `dist/ward-hook.mjs` |
| Installable package | Kiro power (Agent Plugins layout) | `power/hexproof/plugin.json`, `mcp.json`, `skills/install-wards/SKILL.md` |
| Check, scan, list, replay tools | MCP server | `src/mcp/`, `.kiro/settings/mcp.json`, `power/hexproof/mcp.json` |
| No-false-positive proof and planted gap | Property-based tests written by Kiro | `tests/property/`, `docs/property-tests.md`, `bin/pbt-planted-gap.ts` |
| Hook and power format research | Kiro web research in spec mode | `docs/research/kiro-hooks-and-powers.md` |
| Credits (431.24 of the 4,000 bonus pool after session 14; the pool was shared with another project on the same account, so per-session deltas are approximate) | `/usage` ledger | `docs/kiro-logs/credits.md` |
| Cut scope documented | Spec marked CUT | `.kiro/specs/live-arena/requirements.md` |

Links: repository `https://github.com/suganthikannan093-hue/hexproof`. Hosted demo (static GitHub Pages, no backend, no keys): `https://suganthikannan093-hue.github.io/hexproof/`. Demo video: recorded (see `docs/submission/video-cut.md`); YouTube link to be added.
