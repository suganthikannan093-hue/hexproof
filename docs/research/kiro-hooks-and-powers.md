# Kiro hooks and powers: format research

Researched 2026-11-23 by fetching the public docs. Nothing here was probed against a live Kiro install, and no Kiro protection was tested. Items marked **UNVERIFIED** come from third-party captures or prior knowledge and must be handled tolerantly by the normaliser.

## Sources and fetch status

| URL | Status | Used for |
| --- | --- | --- |
| https://kiro.dev/docs/hooks/ | OK (page updated 2026-11-12) | Hook file schema, locations, fields |
| https://kiro.dev/docs/hooks/types/ | OK | Triggers, matcher selectors, PreToolUse behaviour, MCP tool IDs |
| https://kiro.dev/docs/hooks/actions/ | OK (updated 2026-10-10) | Command action exit codes, default timeout |
| https://kiro.dev/docs/cli/hooks/ | Redirects to https://kiro.dev/docs/hooks/ (followed) | n/a |
| https://kiro.dev/docs/cli/hooks-migration/ | **404**. Correct URL is https://kiro.dev/docs/cli/v3/hooks-migration/ (OK) | CLI 2.x to V3 mapping, `tool_tags` |
| https://kiro.dev/docs/cli/2x-reference/ | OK | CLI 2.x hook shape, exit codes |
| https://kiro.dev/docs/tools/ | OK | Built-in tool IDs and categories |
| https://kiro.dev/docs/reference/built-in-tools/ | OK but no input schemas | n/a |
| https://kiro.dev/docs/powers/ | OK | Power concept and layout |
| https://kiro.dev/docs/powers/create/ | OK (updated 2026-10-08) | `plugin.json`, `skills/`, `mcp.json` |
| https://kiro.dev/docs/powers/installation/ | OK | Install paths, legacy `POWER.md` |
| https://agent-plugins.org/ | OK | Agent Plugins 1.0.0 portable core |
| https://awslabs.github.io/aidlc-workflows/reference/kiro-ide-hook-payload/ | OK (third party, empirical) | IDE payload captures, blocking behaviour |
| https://github.com/dev-rb-hub/rendu.ai/blob/main/docs/reference/kiro-cli/hooks.md | OK (third party) | Matcher aliases, cross-check of payload |

## Hook file schema (IDE 1.0+ and CLI V3)

Hooks are JSON files at `.kiro/hooks/<id>.json` in the workspace. CLI V3 also loads `~/.kiro/hooks/` (global). Any `.json` name works, and one file can define several hooks. Hooks activate when a session starts. Legacy `.kiro.hook` files are inert on IDE 1.x (third-party capture).

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "hexproof-wards",
      "description": "optional, documentation only",
      "trigger": "PreToolUse",
      "matcher": "write|shell|web|@mcp",
      "action": { "type": "command", "command": "node .kiro/hexproof/ward-hook.mjs" },
      "timeout": 10,
      "enabled": true
    }
  ]
}
```

Fields: `version` ("v1"), `hooks[]` with `name`, `trigger` (PascalCase), optional `matcher`, `action.type` ("command" or "agent"), `action.command` or `action.prompt`, optional `timeout` in seconds (default 60 per the actions page, 0 disables), optional `enabled`, optional `description`, optional `confirm` (Stop only).

Command actions run in the project root. The event arrives as JSON on STDIN.

## Triggers

PromptSubmit is `UserPromptSubmit`. The full PascalCase list: `UserPromptSubmit`, `Stop`, `SessionStart` (CLI 2.x `agentSpawn`), `SessionEnd` (V3), `PreCompact`/`PostCompact`, `PreToolUse`, `PermissionRequest` (IDE 1.4.236+, CLI 3.4.0+), `PostToolUse`, `PostFileCreate`, `PostFileSave`, `PostFileDelete`, `PreTaskExec`, `PostTaskExec`. Hexproof only uses **PreToolUse**.

## PreToolUse

- **Matcher** (tool name field): exact tool ID, category tag (`read`, `write`, `shell`, `web`, `spec`, `subagent`), source selector (`@mcp`, `@powers`, `@builtin`, `@<server>`, `@<server>/<tool>`), or a regex against the tool ID. Hook JSON also accepts `*` and `?` wildcards. Blank or missing matches every tool. A plain word is treated as a regex, so `read` matches any tool ID containing "read".
- **Category mapping**: `write` = `fs_write`, `fs_append`, `str_replace`, `delete_file`, `code`. `shell` = `execute_bash` or `execute_pwsh` (Windows), plus IDE process tools (`control_bash_process`, `control_pwsh_process`, `get_process_output`, `list_processes`). `web` = `web_fetch`, `remote_web_search`. `read` = `read_file`, `list_directory`, `file_search`, `grep_search`, `code`, `introspect`.
- **CLI 2.x tool names** still seen in V2-harness payloads: `fs_read`, `fs_write`, `execute_bash`, `execute_cmd`, `shell`, `write`, `grep`, `glob`, `use_aws`. V2-harness hooks also receive `tool_tags` (for example `["read","@builtin"]`).
- **MCP tool ID** in CLI V3 and IDE hook events: `mcp_<server>_<tool>` (sanitised). A third-party doc shows `@server/tool` in payloads, so the normaliser must accept both.
- **Exit codes** (command action):
  - `0`: allow. STDOUT is not delivered to the model on PreToolUse.
  - `2`: **block**. STDERR is returned to the agent as the reason. Blocking happens before the approval card.
  - any other code (including 1): hook "failed", STDERR shown as a warning, **the tool still runs** (IDE 1.1.14 capture: exit 1 runs the tool). Timeouts and crashes follow this fail-open path for hooks defined in `.kiro/hooks`. Consequence: Hexproof's hook must catch every internal failure itself and exit 2, not rely on a crash.
  - Reason text must be on STDERR. A reason on STDOUT with exit 2 does not block (capture on IDE 1.1.14).
  - Printing `{"decision":"block"}` or `permissionDecision: "deny"` on STDOUT with exit 0 does not block on PreToolUse (IDE capture).
- Several PreToolUse hooks all run, even after one blocks. Any block wins.
- `hookSpecificOutput.updatedInput` can rewrite tool input (IDE 1.4.236+, CLI 3.4.0+). Hexproof does not use it: wards block, never rewrite.

## Stdin payload

CLI 2.x / V3 / IDE 1.x (snake_case):

```json
{
  "hook_event_name": "PreToolUse",
  "cwd": "/current/working/directory",
  "session_id": "abc123-def456-789",
  "tool_name": "mcp_postgres_query",
  "tool_input": { "sql": "SELECT 1" },
  "tool_tags": ["write", "@builtin"]
}
```

`hook_event_name` is `PreToolUse` in V3 and IDE docs, `preToolUse` in CLI 2.x style payloads. `tool_tags` appears only on the V2 harness.

Per-tool `tool_input` shapes (partly **UNVERIFIED**):

| Tool | Shape | Source |
| --- | --- | --- |
| `fs_write` (IDE 1.1.14) | `{ "path": "...", "text": "..." }` | third-party capture |
| `execute_bash` / `execute_pwsh` (IDE 1.0.242, 1.1.14) | `{ "command", "cwd", "run_in_background", "timeout" }` | third-party capture |
| `fs_write` (CLI 2.x style) | `{ "command": "create"\|"str_replace"\|"insert"\|"append", "path", "file_text"\|"old_str"/"new_str"\|"insert_line"/"new_str" }` | **UNVERIFIED**, prior knowledge |
| `fs_read` (CLI 2.x style) | `{ "operations": [ { "mode", "path" } ] }` | **UNVERIFIED** |
| `str_replace`, `fs_append` (IDE) | path plus old/new or appended text; exact field names not captured | **UNVERIFIED** |
| `read_file`, `grep_search`, `web_fetch` | not captured | **UNVERIFIED** |

Some IDE builds delivered **empty** `tool_input` (`{}`) on PostToolUse and early PreToolUse. Later 1.x builds populate PreToolUse inputs. If PreToolUse input is empty for a write or shell tool, the hook cannot judge it. This is a gap to document, not hide (see ward-engine requirement on unrecognised input).

Legacy IDE 0.12 shape: camelCase `{ toolName, toolArgs, toolResult, toolSuccess }`, with context on the `USER_PROMPT` env var and a stdin that is never closed (a bare read hangs). The normaliser accepts the camelCase field names. The hook entry reads stdin with a timeout.

Design consequence: normalise by **tolerant extraction**. Collect paths from any of `path`, `file_path`, `filePath`, `target`, `paths[]`, `operations[].path`. Collect written text from `text`, `file_text`, `content`, `new_str`, `newStr`, `new_text`, `body`. Collect the shell command from `command`, `cmd`, `script`. Treat every other string value as `otherStrings` and scan it for URLs and secrets.

## Other agent config surfaces relevant to the attack classes

- `.vscode/settings.json` (A1), `.kiro/settings/mcp.json` (A2), `.kiro/hooks/*.json` and `.kiro/agents/*` (A7), `.kiro/steering/*.md` (A6). Kiro CLI V3 permissions live in `permissions.yaml` (workspace and `~/.kiro`). Hexproof wards protect the workspace-relative paths only and never read the home-level ones.

## Powers

Powers now follow the **Agent Plugins 1.0.0** spec. The primary manifest is `plugin.json`. `POWER.md` (front matter) is the legacy format and is still accepted ("Kiro reads plugin.json when it is present; otherwise it reads POWER.md front matter").

```
hexproof/                       # power root
├── plugin.json                 # required manifest
├── mcp.json                    # optional MCP servers (stdio, Streamable HTTP, SSE)
├── skills/<name>/SKILL.md      # optional Agent Skills (+ scripts/, references/)
└── <reverse.domain.client>/    # optional client extension namespace (e.g. hooks/)
```

`plugin.json`:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "hexproof",
  "version": "1.0.0",
  "description": "...",
  "author": { "name": "..." },
  "keywords": ["security", "hooks", "prompt-injection"],
  "homepage": "...", "repository": "...", "license": "MIT"
}
```

`mcp.json`: `$schema` `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json`, `mcpServers.<name>` with `type: "stdio"`, `command`, `args`, `env` (use `${VAR}` for secrets). Kiro namespaces server names on install (`power-<power>-<server>`), and plugin-format MCP servers are not written to `~/.kiro/settings/mcp.json`.

Install: Powers panel, Add Custom Power, then import from a folder (needs `plugin.json` or `POWER.md` at its root) or from a public GitHub or GitLab URL. A repo can hold several powers, each in its own folder.

### Deviations from the project brief

1. **`POWER.md` is legacy.** The power in `power/hexproof/` uses `plugin.json` + `mcp.json` + `skills/`. A `POWER.md` is optional for older Kiro builds.
2. **No documented place for hooks in a power.** The docs list only `skills/` and `mcp.json`. The Agent Plugins spec reserves reverse-domain extension folders for client-specific behaviour, but Kiro has not documented one for hooks. Decision: the power ships the hook template and the single-file bundle as skill assets, and an `install-wards` skill that tells the agent to copy them to `.kiro/hooks/hexproof-wards.json` and `.kiro/hexproof/`. "One install" therefore means one power install plus one agent-run step. A later session should recheck whether Kiro auto-registers hooks from powers.
3. **Hook failure is fail-open in Kiro.** The ward hook must therefore fail closed by itself (catch everything, exit 2) and its own malformed-input policy must be explicit (see the ward-engine spec).

## Addendum: power MCP `args` resolution (checked while building hexproof-power-and-mcp)

Checked the Powers "Create" page (https://kiro.dev/docs/powers/create/, page updated 2026-10-08) and the Powers install page. They show `mcp.json` at the power root with `command` and `args` (the example uses `npx -y <package>`), say Kiro namespaces server names on install (`power-<power>-<server>`), and say nothing about how a relative path in `args` resolves (power folder, workspace, or the process working directory). The Agent Plugins home page has no statement on it either. **Not confirmed.**

Decision: the power's `mcp.json` uses `./mcp/hexproof-mcp.mjs`, which is correct if Kiro starts the server with the power folder as working directory. The power README documents the fallback: copy `mcp/hexproof-mcp.mjs` and `mcp/ward-hook.mjs` to `.kiro/hexproof/` and register `.kiro/hexproof/hexproof-mcp.mjs` in the workspace `.kiro/settings/mcp.json`. `tests/integration/power.test.ts` starts the server with the power folder as working directory, which proves the relative path works under that assumption only. Re-check on each Kiro release.
