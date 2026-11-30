---
name: hexproof
displayName: Hexproof
description: Deterministic PreToolUse wards against known, patched prompt-injection classes A1 to A7, plus an MCP server to check tool calls, scan a repo, list wards, and replay recorded attacks.
keywords:
  - security
  - hooks
  - prompt-injection
  - mcp
author: Hexproof
---

See `README.md` in this folder. This file exists for Kiro builds that read `POWER.md` instead of `plugin.json`. The content is the same: run the `install-wards` skill to install the ward hook, and use the `hexproof` MCP server tools `check_tool_call`, `scan_repo`, `list_wards`, and `replay_attack`.
