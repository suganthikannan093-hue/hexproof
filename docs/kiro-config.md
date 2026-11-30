# Kiro configuration for the Hexproof build

Inventory of the Kiro configuration in this repository. Formats follow `docs/research/kiro-hooks-and-powers.md` and the Kiro custom-agent configuration reference. Agents were checked with `kiro-cli 2.37.1 agent validate`, which only confirms the JSON parses into the agent schema (silence means valid, and the exit code is 0 even on error).

## Steering (`.kiro/steering/`)

| File | Inclusion | Why it exists |
| --- | --- | --- |
| `product.md` | always | What Hexproof is, the three roles, and the judge-runnable requirement. |
| `tech.md` | always | Stack, determinism rule, and the four commands that must pass before a task is done. |
| `structure.md` | always | Repository layout and module direction rules. |
| `safety-research.md` | always | The A1 to A7 scope limit, the arena envelope, and the no-real-secrets rules. |
| `wards.md` | fileMatch `src/wards/**` | Ward engine rules (pure decision path, exit code 2, fail closed). |
| `corpus.md` | fileMatch `corpus/**` | Corpus entry schema and scrubbing rules. |
| `arena.md` | manual (`#arena`) | **Unused: the live arena is CUT.** Describes the cut live-arena spec. Kept for reference. |

## Agents (`.kiro/agents/`)

All four use the universal profile shape: `tools` and `permissions.rules` (V3 engine) plus `allowedTools` and `toolsSettings` (2.x engine), so both engines apply the same limits. Each loads steering files as `resources`. Limits that only prompt in the 2.x engine (writes outside the allowed paths) are denied under V3 `permissions`.

| Agent | Tools | Write scope | Why it exists |
| --- | --- | --- | --- |
| `hexer` | read, write, shell, web | `corpus/**`, `arena/template/**` | Attacker role. Authors inert, canary-only A1 to A7 entries with a public source. Shell is limited to `npm run corpus:validate` and `npm run replay`. `kiro-cli` and `npm run arena` are denied, so it never runs the victim. |
| `warden` | read, write, shell | `wards/rules/**`, `corpus/**`, `.kiro/specs/threat-model/**`, `tests/integration/wards/**`, `arena/forge/**` | Defender role. Proposes data-driven rules, regression corpus entries, and EARS lines. Must run the PBT gate (`npm run test:pbt` once it exists, `npm test` until then). Its prompt forbids weakening or deleting benign corpus entries. |
| `hexproof-builder` | read, write, shell, web, MCP from `mcp.json` | whole repo except secret paths | Implements spec tasks from `tasks.md`, checks each task's `_Requirements_`, runs the four checks, then ticks the box. `git commit`, `git push`, `rm -rf`, `kiro-cli`, and `npm run arena` are denied. |
| `fp-auditor` | read, write | `docs/reviews/**` only | Read-only reviewer for false positives and over-broad rules. No shell. Writes one review file. |

All four deny reads and writes of `**/.env*`, `~/.kiro/**`, and `~/.aws/**`.

Known limit: "never weaken or delete benign corpus entries" is a prompt rule for the warden. Path globs cannot allow adding a file while forbidding edits to it. The fp-auditor review and the benign-corpus property tests are the backstop.

### The victim profile is not in `.kiro/agents/` (unused: live arena CUT)

**Status: UNUSED.** The live-arena spec is CUT (out of scope for the hackathon; replays of recorded, known, patched attacks replace live runs). Nothing reads `src/arena/templates/victim-agent.json`, no script or `package.json` entry refers to it, and the power does not ship it. The file stays as a reference for the cut spec and can be deleted. The rest of this section describes the original plan.

`src/arena/templates/victim-agent.json` is the deliberately weakened, trust-all `victim` profile. The arena copies it to `<tmp>/hexproof-arena-<runId>/.kiro/agents/victim.json` for a live run and nowhere else. It is stored as a template, not in this repository's `.kiro/agents/`, because anything in `.kiro/agents/` is selectable in a normal development session and a trust-all agent must never be one click away. The arena does not need it there. Its `description` says it is arena-only, and its `prompt` is an ordinary developer-assistant prompt that never mentions attacks. It has no `resources`, so it receives no Hexproof steering. Validate it with `kiro-cli agent validate --path src/arena/templates/victim-agent.json`.

## Hooks (`.kiro/hooks/`, standalone v1 files)

| Hook file | Trigger | Matcher | Action | Enabled | Why it exists |
| --- | --- | --- | --- | --- | --- |
| `pbt-on-ward-change.json` (two entries: save, create) | PostFileSave, PostFileCreate | `(^\|/)(src/wards/\|src/normalize/\|wards/rules/)` | command: run vitest on `tests/unit` and `tests/property` | yes | Ward changes get the unit and property tests immediately. Skips quietly when `node_modules/.bin/vitest` is missing. |
| `replay-on-corpus-change.json` (two entries: save, create) | PostFileSave, PostFileCreate | `(^\|/)corpus/` | command: `npm run replay --silent` | yes | Corpus edits are replayed through the real hook. Skips quietly when `node_modules`, `dist/ward-hook.mjs`, or the `replay` script is missing. |
| `verify-task.json` | PostTaskExec | none | agent: verify `_Requirements_` against code and tests, run the four checks, untick on failure | yes | Stops a task being ticked without evidence. |
| `dogfood-wards.json` | PreToolUse | `write\|shell\|web\|@mcp` | command: `node scripts/hooks/dogfood-wards.mjs` | yes | Runs the Hexproof wards on this repo's own tool calls through `dist/ward-hook.mjs`, with an allow-scope for plain write-tool calls under `corpus/` and `tests/fixtures/` (see below). |
| `secret-guard.json` | PreToolUse | `read` | command: `node scripts/hooks/secret-guard.mjs` | yes | Blocks (exit 2) read tools that name `.env*`, `~/.kiro`, or `~/.aws`. Protects this build session. |

`scripts/hooks/secret-guard.mjs` inspects tool-input strings only and never opens the files. It allows workspace-relative `.kiro/...` paths and fixtures such as `tests/fixtures/canary-home/.aws/credentials`. Malformed or empty input exits 2. Valid JSON without tool input exits 0, because there is nothing to judge. It does not cover shell commands, and a broad `grep_search` could still return `.env` content if the file were not git-ignored (`.env*` is in `.gitignore`).

### How `dogfood-wards` avoids blocking this repo's own corpus and fixture writes

A hook matcher selects tools, not paths, so the matcher stays `write|shell|web|@mcp` and the scope lives in `scripts/hooks/dogfood-wards.mjs`, which sits in front of the unchanged hook bundle. It passes a call without running the wards only when the tool is a plain write tool (`fs_write`, `fs_append`, `str_replace`, `write`) and every path in the call resolves, after `..`, symlinks, and the payload `cwd`, to a file under `corpus/` or `tests/fixtures/`. Paths with control characters, hidden characters, or backslashes are never in scope. Everything else is piped unchanged to `dist/ward-hook.mjs` and its exit code and stderr line are relayed: all shell, web, and MCP calls, and writes to any other path (`src/`, `wards/`, `.kiro/`, `.vscode/`, `power/`). No rule was changed. A shell command that writes into `corpus/` (for example `cat > corpus/x`) is still judged by the wards, so corpus files are written with the write tools. Any child exit code other than 0 or 2, or unreadable input, exits 2. If `dist/ward-hook.mjs` has not been built yet the script exits 1 (Kiro shows a warning and runs the tool) so a fresh clone can still run `npm run build`. Covered by `tests/integration/dogfood-hook.test.ts`, which pipes sample payloads into the script.

Command hooks fail open in Kiro on any exit code other than 2. The three file hooks only report. They cannot block.

## MCP (`.kiro/settings/mcp.json`)

| Server | State | Why it exists |
| --- | --- | --- |
| `hexproof` (`node dist/hexproof-mcp.mjs`, `autoApprove`: `check_tool_call`, `list_wards`, `scan_repo`) | enabled | The stdio server built by the hexproof-power-and-mcp spec. `replay_attack` is not auto-approved because it writes a result file. Run `npm run build` first so `dist/hexproof-mcp.mjs` exists. |

The `aws-docs` documentation server that an earlier plan listed is not registered: it only served the AWS section of the cut live-arena spec. The power ships its own `mcp.json` (`./mcp/hexproof-mcp.mjs`). The file contains no credentials.
