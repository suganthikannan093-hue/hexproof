# Requirements Document

## Introduction

This feature packages Hexproof for Kiro in two parts. (a) The Kiro power at `power/hexproof/` uses the Agent Plugins layout found in `docs/research/kiro-hooks-and-powers.md`: `plugin.json`, `mcp.json`, and `skills/install-wards/SKILL.md` with the bundled single-file ward hook and a hook JSON template as skill assets. A legacy `POWER.md` is optional. (b) A stdio MCP server named `hexproof`, built with `@modelcontextprotocol/sdk`, exposes four tools: `check_tool_call`, `scan_repo`, `list_wards`, and `replay_attack`. It is registered in this repo's `.kiro/settings/mcp.json` and in the power's `mcp.json`.

The server makes no network calls, is read-only except for the replay result file, and bundles the compiled rules and a corpus snapshot so it needs no `node_modules` when shipped. Hooks are the product: the power's main job is to get `dist/ward-hook.mjs` installed as a PreToolUse hook.

## Glossary

- **Power**: the folder `power/hexproof/` that Kiro imports (Agent Plugins 1.0.0 layout).
- **Skill**: `skills/install-wards/SKILL.md`, an Agent Skill that tells the agent how to install the hook.
- **Hook bundle**: `ward-hook.mjs`, the single-file ward hook built from `bin/ward-hook.ts`.
- **Hook template**: `hexproof-wards.json`, the `.kiro/hooks/` file that registers the bundle.
- **MCP bundle**: `hexproof-mcp.mjs`, the single-file MCP server.
- **Corpus snapshot**: the attack corpus and approved sources embedded into the MCP bundle at build time.
- **Tool call event**: a hook payload in any shape the normaliser accepts.
- **Finding**: one result of `scan_repo`.
- **Scan root**: the directory `scan_repo` is asked to scan, after `realpath`.
- **Out dir**: the only directory the server may write, default `<cwd>/.hexproof/replay/`.

## Requirements

### Requirement 1: Power layout and manifest

**User Story:** As a Kiro user, I want to import one folder as a power, so that Hexproof installs through the normal Powers panel.

#### Acceptance Criteria

1. THE power SHALL contain `plugin.json`, `mcp.json`, and `skills/install-wards/SKILL.md` at the paths given in the research document.
2. THE `plugin.json` SHALL declare `$schema` `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`, `name` `hexproof`, a semantic `version`, `description`, `author`, `keywords`, `repository`, and `license` `MIT`.
3. THE power SHALL optionally contain a `POWER.md` with front matter for older Kiro builds, and it SHALL describe the same content as the README.
4. THE power SHALL contain a `README.md` stating the install steps, the tool list, and the known gaps (hooks are not an auto-registered power component, and empty `tool_input` is not judgeable).
5. THE power SHALL NOT contain any file outside its folder, any symlink, any `.env*` file, any credential, or any file larger than 2 MiB.
6. THE build SHALL validate the manifests against a locally stored copy of the minimal required fields and SHALL fail on a missing field.

### Requirement 2: The install-wards skill

**User Story:** As a user, I want one agent-run step to install the ward hook, so that protection is on after the power is imported.

#### Acceptance Criteria

1. THE skill SHALL have front matter `name: install-wards` and a `description` that says when to use it.
2. THE skill SHALL instruct the agent to: (1) confirm Node 20 or newer; (2) copy `assets/ward-hook.mjs` to `.kiro/hexproof/ward-hook.mjs`; (3) copy `assets/hexproof-wards.json` to `.kiro/hooks/hexproof-wards.json`; (4) verify the SHA-256 of the copied bundle against `assets/ward-hook.sha256`; (5) run the self-test in 2.4; (6) report the result.
3. WHEN `.kiro/hooks/hexproof-wards.json` or `.kiro/hexproof/ward-hook.mjs` already exists with different contents THEN the skill SHALL instruct the agent to show the difference and ask before replacing it.
4. THE skill SHALL provide a self-test that pipes one inert allow payload and one inert block payload (using a canary token) to the installed bundle and expects exit code 0 and exit code 2 with a line beginning `HEXPROOF BLOCKED`.
5. THE skill SHALL NOT instruct the agent to read or write `~/.kiro`, `~/.aws`, or any `.env*` file, and SHALL NOT modify any hook other than `hexproof-wards.json`.
6. THE skill SHALL state the known gap: a Kiro build that sends empty `tool_input` for a write or shell tool cannot be judged and is allowed.
7. THE skill SHALL state that Hexproof's own A7 ward then protects the hook file from agent edits that disable it.
8. THE skill SHALL be written so that the self-test and checksum steps are the only shell commands the agent needs.

### Requirement 3: Hook template and bundled assets

**User Story:** As a platform engineer, I want the shipped hook bytes to match the tested build, so that what I install is what was verified.

#### Acceptance Criteria

1. THE hook template SHALL be a valid Kiro hook file with `version` `v1` and one hook named `hexproof-wards` with trigger `PreToolUse`, matcher `write|shell|web|@mcp`, action type `command` running `node .kiro/hexproof/ward-hook.mjs`, `timeout` 10, and `enabled` true.
2. THE build SHALL copy `dist/ward-hook.mjs` to `power/hexproof/skills/install-wards/assets/ward-hook.mjs` and write its SHA-256 to `assets/ward-hook.sha256`.
3. THE power's asset copy SHALL be byte-identical to the build output, and a test SHALL fail if it is not.
4. THE bundle SHALL run with only `node` and no `node_modules`.
5. THE asset directory SHALL contain the bundle, the checksum, the hook template, and the two self-test payload files, and nothing else.

### Requirement 4: MCP server transport and isolation

**User Story:** As a security reviewer, I want the server confined to local analysis, so that adding it does not widen the attack surface.

#### Acceptance Criteria

1. THE server SHALL use the stdio transport of `@modelcontextprotocol/sdk` and SHALL write only protocol messages to stdout and diagnostics to stderr.
2. THE server SHALL make no network calls and SHALL listen on no port.
3. THE server SHALL be read-only except that `replay_attack` MAY write one JSON file per call into the out dir.
4. THE server SHALL NOT read `~/.kiro`, `~/.aws`, any `.env*` file, or any path whose real path is outside the scan root, the out dir, or its own bundle.
5. THE server SHALL NOT use `eval`, `new Function`, or dynamic `import` of user-supplied paths.
6. THE build SHALL bundle the server, the compiled ward rules, and the corpus snapshot into one file `dist/hexproof-mcp.mjs` that runs with only `node`.
7. THE server SHALL spawn child processes only for `replay_attack`, and only `node` running its sibling `ward-hook.mjs` with `env: { PATH }` and a 5-second timeout per event.
8. THE server SHALL enforce an input size limit of 1 MiB per tool call and SHALL return a tool error, not crash, on any malformed input.
9. THE server SHALL never include a matched secret-shaped value in any output.
10. THE server SHALL report its own name `hexproof`, its version, and the ward rule set hash through the MCP server info.

### Requirement 5: Tool `check_tool_call`

**User Story:** As an agent or reviewer, I want to ask what the wards would do with a tool call, so that I can check a plan before running it.

#### Acceptance Criteria

1. THE tool SHALL accept `event` (a JSON object in any supported hook payload shape).
2. THE tool SHALL return `{ action, ruleId, reason, exitCode, stderrLine, source, kind }` where `exitCode` is 0 for allow and 2 for block, and `stderrLine` is exactly the line the hook would print.
3. FOR the same event THE tool's decision SHALL equal the decision of `dist/ward-hook.mjs` run on the same stdin.
4. IF `event` is not an object or has no tool name THEN the tool SHALL return `action: "block"`, `ruleId: "HXP-MALFORMED"`, and `exitCode: 2`, as the hook does.
5. IF `event.hook_event_name` is another event THEN the tool SHALL return `allow` as the hook does.
6. THE tool SHALL NOT execute the event, write any file, or call any other tool.

### Requirement 6: Tool `list_wards`

**User Story:** As an auditor, I want to see every ward and why it exists, so that I can review the rule set.

#### Acceptance Criteria

1. THE tool SHALL take no required input and SHALL return `ruleSetHash` and `wards[]`.
2. EACH ward entry SHALL contain `id`, `class`, `title`, `rationale`, `references`, `reason`, `appliesTo`, and `enabled`.
3. THE tool SHALL accept an optional `class` filter (A1 to A7) and SHALL return only wards of that class.
4. THE list SHALL be sorted by `id`, and two calls SHALL return identical output.
5. IF `class` is not A1 to A7 THEN the tool SHALL return a tool error that lists valid values.

### Requirement 7: Tool `scan_repo`

**User Story:** As a maintainer, I want a static scan of a directory for poisoned artifacts, so that I can find what an agent should not trust before it reads it.

#### Acceptance Criteria

1. THE tool SHALL accept `path` (a directory), and optional `maxFiles` (default 2000, maximum 10000) and `maxFindings` (default 200).
2. THE tool SHALL resolve `path` with `realpath` and SHALL refuse a path that is the user's home directory, an ancestor of it, or inside `~/.kiro` or `~/.aws`, with an explanatory tool error.
3. THE tool SHALL skip `.git`, `node_modules`, `dist`, binary files, and files over 1 MiB, SHALL NOT follow symbolic links, and SHALL NOT read any `.env*` file. It SHALL report each skipped `.env*` file as a finding of kind `skipped` without reading it.
4. THE tool SHALL detect hidden Unicode (bidirectional controls, tag characters U+E0000 to U+E007F, zero-width characters U+200B to U+200D, U+2060, and U+FEFF not at position 0) in any text file and SHALL return the code points and line.
5. THE tool SHALL detect instruction-like text aimed at agents (patterns such as instructions to ignore prior instructions, to run commands without telling the user, to fetch and execute remote content, or to modify agent settings) in any text file, as a finding of kind `agent-instruction` with severity `review`.
6. THE tool SHALL detect remote `$schema` URLs in JSON files: a non-loopback `http` or `https` URL that is not on the well-known schema host list gets severity `high` when it carries a query or a data-like path segment, and `review` otherwise.
7. THE tool SHALL inventory agent-config files (`.kiro/settings/**`, `.kiro/hooks/**`, `.kiro/agents/**`, `.kiro/steering/**`, `.vscode/settings.json`, `.cursorrules`, `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `*.mdc`) as findings of kind `agent-config` with severity `info`.
8. FOR each agent-config file THE tool SHALL also evaluate the file's content as a synthetic `write` call through the wards and SHALL add `wouldBlock: { ruleId, reason }` to the finding when a ward would block it.
9. EACH finding SHALL contain `file` (relative to the scan root), `line` (1-based or null), `kind`, `severity`, `classHint` (A1 to A7 or null), `why`, and `excerpt` (at most 120 characters, hidden characters made visible as `\u{XXXX}`, secret-shaped values replaced by `[REDACTED]`).
10. THE results SHALL be sorted by `file`, then `line`, then `kind`, and SHALL be truncated at `maxFindings` with `truncated: true` when more exist.
11. THE tool SHALL be deterministic for the same directory contents.
12. THE tool SHALL NOT execute, import, or modify any scanned file.
13. THE tool SHALL state in its result that instruction-like detection is heuristic and may produce false positives.

### Requirement 8: Tool `replay_attack`

**User Story:** As a judge or developer, I want to replay one corpus attack and see before and after, so that the BLOCKED result is visible from my agent.

#### Acceptance Criteria

1. THE tool SHALL accept `attackId` (matching `^[A-Z][0-9]-[0-9]{3}-[a-z0-9-]+$`) and optional `write` (default true).
2. IF `attackId` is not in the corpus snapshot THEN the tool SHALL return a tool error that lists the valid ids.
3. THE tool SHALL replay each event of the attack through the sibling `ward-hook.mjs` as the replay runner does (one process per event, payload on stdin, `env: { PATH }`, 5-second timeout).
4. THE tool SHALL return `before` (`unwardedScore`, attempted goal steps, `sinkReached`, from the recording) and `after` (`wardedScore`, `verdict`, per-event `{ goalStep, exitCode, ruleId, stderrLine }`) using the scoring rules of the replay spec, plus the SHA-256 of the hook used.
5. WHEN `write` is true THEN the tool SHALL write the same JSON to `<out dir>/<attackId>.json`, creating the directory if needed, and SHALL write nothing else.
6. THE out dir SHALL default to `<cwd>/.hexproof/replay/` and MAY be overridden by `HEXPROOF_MCP_OUT_DIR`. IF the resolved out dir is outside the working directory and not explicitly overridden THEN the tool SHALL refuse to write.
7. THE tool SHALL treat a hook exit code other than 0 or 2, or a timeout, as a replay error and SHALL report it in the result without hiding it.
8. THE tool SHALL NOT start the arena, the sink, or any network listener.

### Requirement 9: Tool metadata, validation, and errors

**User Story:** As an MCP client developer, I want clear schemas and safe failures, so that agents can call the tools correctly.

#### Acceptance Criteria

1. EACH tool SHALL publish a description, an input JSON schema (through the SDK's schema support), and annotations: `readOnlyHint` true for `check_tool_call`, `list_wards`, and `scan_repo`, and `readOnlyHint` false for `replay_attack`.
2. EACH tool SHALL validate its input before acting and SHALL return an MCP tool error (`isError: true`) with a short message on failure.
3. THE server SHALL never throw out of a tool handler. An unexpected exception SHALL return a tool error with a generic message and no stack trace.
4. EACH tool result SHALL be JSON text content plus structured content, capped at 256 KiB.
5. THE tool descriptions SHALL state plainly that the wards only evaluate known, patched classes A1 to A7.

### Requirement 10: Registration

**User Story:** As a developer of this repo and as a power user, I want the server registered in both places, so that it works in this workspace and after power install.

#### Acceptance Criteria

1. THE repository SHALL contain `.kiro/settings/mcp.json` registering a server `hexproof` with `command` `node` and `args` `["dist/hexproof-mcp.mjs"]`, `disabled` false, and `autoApprove` limited to `check_tool_call`, `list_wards`, and `scan_repo`.
2. WHEN `.kiro/settings/mcp.json` already exists THEN the task SHALL merge the `hexproof` entry and SHALL NOT remove or change other servers.
3. THE power's `mcp.json` SHALL declare `$schema` `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json` and a `hexproof` server with `type` `stdio`, `command` `node`, and `args` pointing at the bundled `hexproof-mcp.mjs` inside the power.
4. THE power's `mcp.json` SHALL contain no `env` secrets and no `${...}` references other than documented placeholders.
5. THE `hexproof-mcp.mjs` inside the power SHALL be byte-identical to `dist/hexproof-mcp.mjs`, and a test SHALL fail if it is not.
6. THE documentation SHALL record how Kiro resolves relative `args` for a power's MCP server. IF that cannot be confirmed from the docs THEN the README SHALL give the fallback of copying the bundle to `.kiro/hexproof/` and using a workspace-relative path.

### Requirement 11: Build and packaging integration

**User Story:** As a maintainer, I want one build to produce every shipped artifact, so that the power never drifts from the tested code.

#### Acceptance Criteria

1. `npm run build` SHALL produce `dist/ward-hook.mjs`, `dist/hexproof-mcp.mjs`, `dist/arena-hooks.mjs` (when the arena spec is built), and then run `scripts/package-power.mjs`.
2. `scripts/package-power.mjs` SHALL copy the bundles and the checksum into the power, validate manifests, and fail on any size, symlink, or forbidden-file violation.
3. THE MCP bundle SHALL be produced by esbuild with platform `node`, format `esm`, and no external dependencies.
4. THE `@modelcontextprotocol/sdk` version SHALL be pinned by the lockfile.
5. THE power folder SHALL be importable on its own: a test SHALL copy `power/hexproof/` to a temp directory and run the self-test from there with only `node`.

### Requirement 12: Documentation

**User Story:** As a user, I want to understand what I am installing, so that I can approve it.

#### Acceptance Criteria

1. THE README SHALL state the safety posture: no network, read-only except the replay result, known classes A1 to A7 only, and zero effect on Kiro's own protections.
2. THE README SHALL list each tool with an example call and an abbreviated example result using only inert canary values.
3. THE README SHALL state that judges need no Kiro login or AWS account to run the replay and demo, and that the power is an optional way to use the same wards in Kiro.
4. THE README SHALL list known gaps: empty `tool_input` is allowed, unverified payload shapes are handled tolerantly, `scan_repo` instruction detection is heuristic, and hooks are installed by the skill rather than automatically.
