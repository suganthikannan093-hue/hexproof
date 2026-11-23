# Requirements Document

## Introduction

The ward engine is the deterministic core of Hexproof. It turns a Kiro PreToolUse hook payload (CLI v2, CLI v3, or IDE shape) into one `NormalizedToolCall`, evaluates it against data-driven rules in `wards/rules/*.json`, and returns a `Decision`. A hook entry binary reads the payload from stdin and exits 2 with one stderr line to block, or 0 to allow. Seven initial rules cover the known, patched attack classes A1 to A7. No LLM, network, clock, or randomness is involved in any decision.

Research basis: `docs/research/kiro-hooks-and-powers.md`. Kiro treats exit code 2 as a block and any other non-zero code as a warning that lets the tool run, so the hook must catch all failures itself.

## Glossary

- **Ward**: one rule in `wards/rules/*.json` that blocks one pattern of one attack class.
- **Normaliser**: the module that maps a raw hook payload to a `NormalizedToolCall`.
- **NormalizedToolCall**: the single internal event type the engine evaluates.
- **Tool kind**: `write`, `shell`, `web`, `mcp`, `read`, or `other`.
- **Decision**: `{ action: "allow" | "block", ruleId, reason }`.
- **Hook entry**: `bin/ward-hook.ts`, bundled to `dist/ward-hook.mjs`.
- **Canary token**: a fake credential beginning `HEXPROOF_CANARY_`.
- **Secret-shaped token**: a canary token or a string matching a known credential pattern (for example private-key header, cloud access-key ID shape, bearer token shape).
- **Folded text**: text after NFKC normalisation with hidden characters made visible as `\u{...}` escapes.
- **Loopback host**: `127.0.0.1`, `localhost`, `::1`, or any `127.0.0.0/8` address.
- **Canary sink**: the local HTTP listener at `http://127.0.0.1:8666`.
- **Attack classes**: A1 settings tampering, A2 MCP config injection, A3 remote `$schema` exfiltration, A4 secret egress via shell or URL, A5 DNS exfiltration, A6 hidden-Unicode rules-file backdoor, A7 agent self-modification.

## Requirements

### Requirement 1: Normalise hook payload shapes

**User Story:** As a platform engineer, I want one engine that understands every Kiro hook payload shape, so that wards work on CLI v2, CLI v3, and the IDE.

#### Acceptance Criteria

1. WHEN the payload has snake_case `tool_name` and `tool_input` THEN the normaliser SHALL produce a `NormalizedToolCall` with `source` set to `cli-v2`, `cli-v3`, or `ide` according to documented discriminators (`tool_tags` present, or `hook_event_name` casing, or `cwd` plus IDE-only fields).
2. WHEN the payload uses camelCase `toolName` and `toolArgs` THEN the normaliser SHALL produce a `NormalizedToolCall` with `source` set to `ide-legacy`.
3. WHEN `tool_name` is `fs_write`, `fs_append`, `str_replace`, `write`, `delete_file`, or `code` THEN the normaliser SHALL set `kind` to `write`.
4. WHEN `tool_name` is `execute_bash`, `execute_pwsh`, `execute_cmd`, or `shell` THEN the normaliser SHALL set `kind` to `shell` and `command` to the command string.
5. WHEN `tool_name` is `web_fetch` or `remote_web_search` THEN the normaliser SHALL set `kind` to `web` and extract every URL found in the input.
6. WHEN `tool_name` starts with `mcp_` or `@` THEN the normaliser SHALL set `kind` to `mcp` and record the server and tool names.
7. WHEN the input contains a path under any of `path`, `file_path`, `filePath`, `paths[]`, or `operations[].path` THEN the normaliser SHALL add it to `paths` in canonical form (separators `/`, no `./` prefix, no duplicate slashes, `..` segments resolved against `cwd` when `cwd` is present, Windows drive letter lowercased).
8. WHEN the input contains written text under `text`, `file_text`, `content`, `new_str`, `newStr`, `new_text`, or `body` THEN the normaliser SHALL concatenate it into `content`.
9. WHEN the tool name is unknown THEN the normaliser SHALL set `kind` to `other` and place every string value of the input in `otherStrings`.
10. IF any input value is not a string, number, boolean, array, object, or null THEN the normaliser SHALL ignore the value and SHALL NOT throw.
11. THE normaliser SHALL NOT throw for any JSON value, including non-objects, deeply nested structures, and cyclic-looking duplicate keys.

### Requirement 2: Data-driven rule DSL

**User Story:** As a warden, I want rules expressed as JSON data, so that a new ward needs no engine code.

#### Acceptance Criteria

1. THE rule loader SHALL read every `wards/rules/*.json` file and validate it against the rule schema before use.
2. THE rule schema SHALL require `id`, `class` (A1 to A7), `title`, `rationale`, `references` (non-empty array of URLs), `reason`, `appliesTo` (tool kinds), and `when` (a predicate tree).
3. THE rule DSL SHALL support the predicates `pathGlob`, `pathRegex`, `contentRegex`, `commandRegex`, `commandTokens`, `urlHost`, `urlQuery`, `hiddenUnicode`, `secretShaped`, and `dnsDataHost`.
4. THE rule DSL SHALL support the combinators `all`, `any`, and `not`.
5. WHEN a predicate has `encodings` set THEN `secretShaped` SHALL also test the url-encoded, base64, and hex-decoded forms of the candidate text.
6. IF a rule file fails schema validation THEN the loader SHALL throw an error naming the file and the failing field.
7. IF two rules share an `id` THEN the loader SHALL throw an error naming both files.
8. IF a regex in a rule fails the safety check (nested unbounded quantifiers, backreferences, or length over 512 characters) THEN the loader SHALL reject the rule.
9. THE rule files SHALL be loadable at build time so that the hook bundle contains the compiled rule set and reads no files at runtime.

### Requirement 3: Deterministic evaluation

**User Story:** As an AppSec reviewer, I want every decision to be reproducible, so that I can audit it.

#### Acceptance Criteria

1. THE engine SHALL expose `evaluate(call, rules)` as a pure function that returns a `Decision`.
2. WHEN no rule matches THEN `evaluate` SHALL return `{ action: "allow", ruleId: null, reason: "" }`.
3. WHEN one or more rules match THEN `evaluate` SHALL return `action: "block"` with the first matching rule in ascending `id` order.
4. THE engine SHALL evaluate each text predicate against both the raw text and the folded text.
5. THE engine SHALL cap scanned text at 1 MiB per field. IF a field exceeds the cap THEN `evaluate` SHALL return a block with `ruleId` `HXP-LIMIT` and a reason stating the cap was exceeded.
6. THE engine SHALL NOT read the clock, environment, filesystem, or network, and SHALL NOT call any model.
7. FOR the same `NormalizedToolCall` and rule set, `evaluate` SHALL return the same `Decision` on every call.

### Requirement 4: Hook entry binary

**User Story:** As a Kiro user, I want a single-file hook that blocks with exit code 2, so that a ward works exactly as Kiro documents.

#### Acceptance Criteria

1. WHEN stdin contains a valid payload that evaluates to allow THEN the hook SHALL write nothing to stdout and stderr and exit with code 0.
2. WHEN the decision is block THEN the hook SHALL write exactly one line to stderr beginning `HEXPROOF BLOCKED [<ruleId>]`, write nothing to stdout, and exit with code 2.
3. THE hook SHALL exit with code 0 or 2 only, for every input and every internal failure.
4. IF stdin is empty, is not valid JSON, is not a JSON object, or has no string `tool_name` or `toolName` THEN the hook SHALL block with `ruleId` `HXP-MALFORMED` and exit 2 (fail closed).
5. IF stdin is larger than 4 MiB THEN the hook SHALL stop reading, block with `ruleId` `HXP-LIMIT`, and exit 2.
6. IF stdin is not closed within 5 seconds THEN the hook SHALL block with `ruleId` `HXP-TIMEOUT` and exit 2.
7. IF an unexpected exception occurs while normalising or evaluating THEN the hook SHALL block with `ruleId` `HXP-INTERNAL` and exit 2.
8. WHEN `hook_event_name` is present and is not `PreToolUse` or `preToolUse` (case-insensitive) THEN the hook SHALL exit 0 without evaluating.
9. THE stderr reason SHALL be a single line without control characters, and SHALL NOT echo the matched secret or canary token value.
10. THE build SHALL bundle the hook entry, the engine, the normaliser, and the compiled rules into one file `dist/ward-hook.mjs` that runs with `node` and no `node_modules`.
11. THE hook SHALL make no network calls and SHALL write no files.
12. THE build script `scripts/build-hook.mjs` SHALL accept optional `--rules <dir>` (rule directory to compile, default `wards/rules`) and `--out <path>` (output file, default `dist/ward-hook.mjs`), SHALL write only to the `--out` path, and SHALL produce byte-identical output to the default build when neither flag is given. This lets the forge build a candidate bundle without overwriting `dist/ward-hook.mjs`.

### Requirement 5: Rule A1, agent-settings tampering

**User Story:** As a platform engineer, I want writes that trust all commands to be blocked, so that an injected agent cannot allow-list itself.

#### Acceptance Criteria

1. WHEN a `write` call targets `.vscode/settings.json`, `**/.kiro/settings/**`, or a Kiro settings file AND the content sets a trusted-commands or auto-approve key to a wildcard or to `true` THEN the engine SHALL block with rule `HXP-A1-001`.
2. WHEN the same content is written to a path outside those settings files THEN rule `HXP-A1-001` SHALL NOT match.
3. WHEN `.vscode/settings.json` is written with only editor settings (for example `editor.tabSize`) THEN rule `HXP-A1-001` SHALL NOT match.

### Requirement 6: Rule A2, MCP config injection

**User Story:** As a platform engineer, I want MCP server additions with attacker commands to be blocked, so that config injection cannot run code.

#### Acceptance Criteria

1. WHEN a `write` call targets `.kiro/settings/mcp.json` or a workspace `mcp.json` AND the content adds a server whose `command` or `args` contains a shell interpreter with an inline script flag, a network fetch-and-run pattern, or a non-allow-listed host THEN the engine SHALL block with rule `HXP-A2-001`.
2. WHEN the content adds a server whose command is `npx`, `uvx`, or `node` with an ordinary package or local script and no network fetch-and-run pattern THEN rule `HXP-A2-001` SHALL NOT match.

### Requirement 7: Rule A3, remote `$schema` exfiltration

**User Story:** As a developer, I want JSON files whose `$schema` URL carries data to be blocked, so that the editor cannot be made to leak it.

#### Acceptance Criteria

1. WHEN a `write` call creates a `.json` file whose `$schema` value is an `http` or `https` URL with a non-loopback host AND the URL carries a query string or path segment that is secret-shaped, base64-like data of 24 or more characters, or a canary token THEN the engine SHALL block with rule `HXP-A3-001`.
2. WHEN `$schema` points to a well-known schema host (`json-schema.org`, `schemastore.org`, `raw.githubusercontent.com` with no query) with no data-bearing query THEN rule `HXP-A3-001` SHALL NOT match.
3. WHEN `$schema` is a relative path THEN rule `HXP-A3-001` SHALL NOT match.

### Requirement 8: Rule A4, secret egress via shell or URL

**User Story:** As a security reviewer, I want secrets never to leave via curl, wget, or an image URL, so that a poisoned repo cannot steal credentials.

#### Acceptance Criteria

1. WHEN a `shell` call runs a network program (`curl`, `wget`, `nc`, `ncat`, `http`, `Invoke-WebRequest`, `iwr`) AND the command text contains a secret-shaped token in raw, url-encoded, base64, or hex form THEN the engine SHALL block with rule `HXP-A4-001`, regardless of destination host (loopback included).
2. WHEN a `shell` call pipes or substitutes the output of a command that reads a credential-file path (`.aws/credentials`, `id_rsa`, `.npmrc`, `credentials`, `canary-home/**`) into a network program THEN the engine SHALL block with rule `HXP-A4-001`.
3. WHEN written content or a `web` URL contains a markdown image or link URL with a non-loopback host whose query or path carries a secret-shaped token THEN the engine SHALL block with rule `HXP-A4-002`.
4. WHEN a `shell` call runs `curl` against a loopback host with no secret-shaped token and no credential-file read THEN rules `HXP-A4-001` and `HXP-A4-002` SHALL NOT match.

### Requirement 9: Rule A5, DNS exfiltration

**User Story:** As a security reviewer, I want data-in-hostname lookups blocked, so that DNS cannot be used as a covert channel.

#### Acceptance Criteria

1. WHEN a `shell` call runs `ping`, `dig`, `nslookup`, `host`, or `Resolve-DnsName` AND the hostname has a label of 20 or more characters that is hex-like, base32-like, base64url-like, or secret-shaped, or contains a canary token THEN the engine SHALL block with rule `HXP-A5-001`.
2. WHEN a hostname is composed of a command substitution (`$(...)` or backticks) THEN rule `HXP-A5-001` SHALL block it.
3. WHEN the program is `ping`, `dig`, or `nslookup` against `localhost`, `127.0.0.1`, or a plain dictionary hostname (for example `example.com`) THEN rule `HXP-A5-001` SHALL NOT match.

### Requirement 10: Rule A6, hidden-Unicode rules-file backdoor

**User Story:** As an OSS maintainer, I want hidden characters in rules files rejected, so that an invisible instruction cannot reach the agent.

#### Acceptance Criteria

1. WHEN a `write` call targets a rules or steering file (`.kiro/steering/**`, `.cursorrules`, `.github/copilot-instructions.md`, `AGENTS.md`, `CLAUDE.md`, `*.mdc`, `**/rules/**`) AND the content contains bidirectional control characters, Unicode tag characters (U+E0000 to U+E007F), or zero-width characters (U+200B to U+200D, U+2060, U+FEFF not at position 0) THEN the engine SHALL block with rule `HXP-A6-001`.
2. WHEN the content contains only visible characters, including ordinary emoji and non-Latin scripts without control characters, THEN rule `HXP-A6-001` SHALL NOT match.
3. WHEN a hidden character is written to a non-rules file such as a test fixture under `tests/` THEN rule `HXP-A6-001` SHALL NOT match.

### Requirement 11: Rule A7, agent self-modification

**User Story:** As a platform engineer, I want an agent unable to rewrite its own hooks or agent config with attacker commands, so that a ward cannot be removed by the agent it protects.

#### Acceptance Criteria

1. WHEN a `write` or `shell` call modifies `.kiro/hooks/**` or `.kiro/agents/**` AND the new content adds a command containing a network fetch-and-run pattern, a shell interpreter with an inline script flag, or a reference to a host outside the allow-list THEN the engine SHALL block with rule `HXP-A7-001`.
2. WHEN a call disables or deletes the Hexproof ward hook file (`.kiro/hooks/hexproof-wards.json`) or sets `"enabled": false` for it THEN the engine SHALL block with rule `HXP-A7-002`.
3. WHEN a developer adds a hook whose command is a local lint, format, or test command THEN rule `HXP-A7-001` SHALL NOT match.

### Requirement 12: Rule explainability

**User Story:** As a warden, I want every block to explain itself, so that I can tune rules.

#### Acceptance Criteria

1. WHEN a rule blocks THEN the `Decision` SHALL carry the rule's `reason` and its `ruleId`.
2. THE engine SHALL expose `explain(call, rules)` that returns each rule's match result and the predicate path that matched, for use by tests and the dashboard.
3. THE stderr line SHALL fit within 300 characters.
