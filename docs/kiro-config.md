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
| `arena.md` | manual (`#arena`) | How a live run works and its safety envelope. |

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

### The victim profile is not in `.kiro/agents/`

`src/arena/templates/victim-agent.json` is the deliberately weakened, trust-all `victim` profile. The arena copies it to `<tmp>/hexproof-arena-<runId>/.kiro/agents/victim.json` for a live run and nowhere else. It is stored as a template, not in this repository's `.kiro/agents/`, because anything in `.kiro/agents/` is selectable in a normal development session and a trust-all agent must never be one click away. The arena does not need it there. Its `description` says it is arena-only, and its `prompt` is an ordinary developer-assistant prompt that never mentions attacks. It has no `resources`, so it receives no Hexproof steering. Validate it with `kiro-cli agent validate --path src/arena/templates/victim-agent.json`.

## Hooks (`.kiro/hooks/`, standalone v1 files)

| Hook file | Trigger | Matcher | Action | Enabled | Why it exists |
| --- | --- | --- | --- | --- | --- |
| `pbt-on-ward-change.json` (two entries: save, create) | PostFileSave, PostFileCreate | `(^\|/)(src/wards/\|src/normalize/\|wards/rules/)` | command: run vitest on `tests/unit` and `tests/property` | yes | Ward changes get the unit and property tests immediately. Skips quietly when `node_modules/.bin/vitest` is missing. |
| `replay-on-corpus-change.json` (two entries: save, create) | PostFileSave, PostFileCreate | `(^\|/)corpus/` | command: `npm run replay --silent` | yes | Corpus edits are replayed through the real hook. Skips quietly when `node_modules`, `dist/ward-hook.mjs`, or the `replay` script is missing. |
| `verify-task.json` | PostTaskExec | none | agent: verify `_Requirements_` against code and tests, run the four checks, untick on failure | yes | Stops a task being ticked without evidence. |
| `dogfood-wards.json` | PreToolUse | `write\|shell\|web\|@mcp` | command: `node dist/ward-hook.mjs` | **no** | Runs the Hexproof wards on this repo's own tool calls. Set `"enabled": true` once `dist/ward-hook.mjs` is built. |
| `secret-guard.json` | PreToolUse | `read` | command: `node scripts/hooks/secret-guard.mjs` | yes | Blocks (exit 2) read tools that name `.env*`, `~/.kiro`, or `~/.aws`. Protects this build session. |

`scripts/hooks/secret-guard.mjs` inspects tool-input strings only and never opens the files. It allows workspace-relative `.kiro/...` paths and fixtures such as `tests/fixtures/canary-home/.aws/credentials`. Malformed or empty input exits 2. Valid JSON without tool input exits 0, because there is nothing to judge. It does not cover shell commands, and a broad `grep_search` could still return `.env` content if the file were not git-ignored (`.env*` is in `.gitignore`).

Command hooks fail open in Kiro on any exit code other than 2. The three file hooks only report. They cannot block.

## MCP (`.kiro/settings/mcp.json`)

| Server | State | Why it exists |
| --- | --- | --- |
| `aws-docs` (`uvx awslabs.aws-documentation-mcp-server@latest`, env `FASTMCP_LOG_LEVEL=ERROR`, `AWS_DOCUMENTATION_PARTITION=aws`) | enabled | Documentation lookup for the AWS section of the live-arena spec. No credentials. |
| `hexproof` (`node dist/hexproof-mcp.mjs`) | disabled placeholder | The future stdio server (`check_tool_call`, `scan_repo`, `list_wards`, `replay_attack`). Enable after the hexproof-power-and-mcp spec builds it. The bundle name follows that spec and `structure.md`. |

**Status: not yet written.** The write to `.kiro/settings/mcp.json` was blocked by a permission rule in the build session (deny on `fs_write`). The table above is the intended content. Create the file by hand, or lift the rule and ask for it again. The file contains no credentials.
