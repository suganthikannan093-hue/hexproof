---
name: install-wards
description: Install the Hexproof ward hook into this workspace (a PreToolUse hook where exit code 2 blocks) and verify it. Use when the user asks to enable Hexproof wards or to harden this workspace against known prompt-injection classes.
---

# Install the Hexproof wards

The wards are a deterministic PreToolUse hook. They block tool calls that match known, patched prompt-injection classes A1 to A7 (agent-settings tampering, MCP config injection, remote `$schema` exfiltration, secret egress, DNS exfiltration, hidden-Unicode rules files, agent self-modification). They do not cover anything else.

Paths below are relative to this skill folder (`assets/`, `scripts/`) or to the user's workspace (`.kiro/`).

## Steps

1. Run `node --version`. It must report 20 or newer. If not, stop and tell the user.
2. If `.kiro/hexproof/ward-hook.mjs` or `.kiro/hooks/hexproof-wards.json` already exists and its contents differ from the files in `assets/`, show the difference and ask the user before replacing anything. If they are identical, skip to step 5.
3. Copy `assets/ward-hook.mjs` to `.kiro/hexproof/ward-hook.mjs` (create the folder). Copy it byte for byte.
4. Copy `assets/hexproof-wards.json` to `.kiro/hooks/hexproof-wards.json`.
5. Run `node <skill folder>/scripts/verify.mjs .kiro/hexproof/ward-hook.mjs`. It compares the SHA-256 of the installed bundle with `assets/ward-hook.sha256`, then pipes the inert payloads `assets/selftest-allow.json` (expects exit 0, no output) and `assets/selftest-block.json` (expects exit 2 and a line starting `HEXPROOF BLOCKED`) to the installed bundle. Both steps are inert and use a canary token only.
6. Report to the user: the two installed paths, the checksum, the self-test result, and the known gaps below.

## Rules for the agent

- Do not read or write `~/.kiro`, `~/.aws`, or any `.env*` file.
- Do not modify any hook other than `.kiro/hooks/hexproof-wards.json`.
- The checksum and self-test in step 5 are the only shell commands this skill needs.

## Known gaps

- A Kiro build that sends an empty `tool_input` for a write or shell tool cannot be judged. Such calls are allowed.
- Kiro does not document hooks as a power component, so this skill installs the hook. Re-run it after updating the power.
- Hexproof's own A7 ward protects `.kiro/hooks/` files, so an agent edit that disables the hook is blocked once the hook is installed.
