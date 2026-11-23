# Design Document

## Overview

Two deliverables share one build. The **power** (`power/hexproof/`) is a plain folder in the Agent Plugins layout that carries the single-file ward hook and the hook JSON template as assets of an `install-wards` skill. The **MCP server** (`src/mcp/`, bundled to `dist/hexproof-mcp.mjs`) lets an agent ask the wards about a tool call, scan a directory for poisoned artifacts, list the rules, and replay a corpus attack.

Decisions:
- **Skill installs the hook.** The research shows the power format has no documented place for hooks. The skill copies the bundle to `.kiro/hexproof/` and the template to `.kiro/hooks/hexproof-wards.json`, then self-tests. Re-check on each Kiro release whether powers can register hooks directly.
- **One bundle per artifact, no `node_modules`.** The MCP bundle embeds the compiled rules (same `CompiledRuleSet` the hook uses) and a corpus snapshot. The power therefore works from any folder.
- **Same engine, same answer.** `check_tool_call` calls `normalizeHookEvent` and `evaluate` in-process. A test asserts it equals the hook binary on the same payloads.
- **`replay_attack` uses the real hook binary.** It spawns the sibling `ward-hook.mjs` like the replay runner. It does not import the engine for replay, so the result is the shipped artifact's answer.
- **Read-only by construction.** Only `replay_attack` writes, only to the out dir, with a validated file name. `scan_repo` resolves real paths, refuses home-level directories, and never reads `.env*`.
- **The arena is not exposed.** `structure.md` mentioned arena tools in `src/mcp/`. This spec keeps the arena CLI-only so an agent cannot start a live run by itself.

## Architecture

```mermaid
flowchart LR
  subgraph repo
    SRC[src/wards, src/normalize, src/replay] --> B1[esbuild]
    RULES[wards/rules/*.json] --> B1
    CORP[corpus/] --> B1
    B1 --> H[dist/ward-hook.mjs]
    B1 --> M[dist/hexproof-mcp.mjs<br/>rules + corpus snapshot embedded]
    H --> PK[scripts/package-power.mjs]
    M --> PK
  end
  PK --> PW
  subgraph PW[power/hexproof/]
    PJ[plugin.json]
    MJ[mcp.json]
    SK[skills/install-wards/SKILL.md]
    AS[assets: ward-hook.mjs, ward-hook.sha256,<br/>hexproof-wards.json, selftest payloads]
    MB[mcp/hexproof-mcp.mjs + ward-hook.mjs]
  end
  PW -- import in Powers panel --> KIRO[Kiro IDE / CLI]
  KIRO -- agent runs skill --> INST[.kiro/hexproof/ward-hook.mjs<br/>.kiro/hooks/hexproof-wards.json]
  KIRO -- stdio --> SRV[hexproof MCP server]
  INST -- PreToolUse stdin --> HK[ward hook, exit 0 / 2]
```

```mermaid
sequenceDiagram
  participant A as Kiro agent
  participant S as hexproof MCP (stdio)
  participant N as normalizeHookEvent + evaluate
  participant HB as ward-hook.mjs (child)
  participant FS as out dir
  A->>S: tools/call check_tool_call {event}
  S->>N: normalise + evaluate (in-process)
  N-->>S: Decision
  S-->>A: {action, ruleId, reason, exitCode, stderrLine}
  A->>S: tools/call replay_attack {attackId}
  S->>S: look up attack in corpus snapshot
  loop each event
    S->>HB: spawn node ward-hook.mjs, payload on stdin (env PATH only)
    HB-->>S: exit 0 / 2, stderr
  end
  S->>S: score before / after
  S->>FS: write <attackId>.json (only if write=true)
  S-->>A: {before, after, events, hookSha256}
```

## Components and Interfaces

### Power layout

```
power/hexproof/
  plugin.json
  mcp.json
  POWER.md                         # optional legacy front matter
  README.md
  mcp/
    hexproof-mcp.mjs               # copy of dist/hexproof-mcp.mjs
    ward-hook.mjs                  # copy of dist/ward-hook.mjs (used by replay_attack)
  skills/install-wards/
    SKILL.md
    assets/
      ward-hook.mjs                # copy of dist/ward-hook.mjs
      ward-hook.sha256
      hexproof-wards.json          # hook template
      selftest-allow.json          # inert payload, expect exit 0
      selftest-block.json          # inert canary payload, expect exit 2
```

`mcp/ward-hook.mjs` and `assets/ward-hook.mjs` are the same bytes. They live twice because the skill copies from its assets and the server finds the hook next to itself. Package-time tests assert both equal `dist/ward-hook.mjs`.

`plugin.json`:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "hexproof",
  "version": "1.0.0",
  "description": "Deterministic PreToolUse wards against known, patched prompt-injection classes, plus an MCP server to check calls, scan repos, and replay attacks.",
  "author": { "name": "Hexproof" },
  "keywords": ["security", "hooks", "prompt-injection", "mcp"],
  "repository": "https://example.invalid/replace-at-release",
  "license": "MIT"
}
```
The repository URL is filled in at release time from the project's real URL. The packaging check requires that it is a valid `https` URL.

`mcp.json` (power):

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  "mcpServers": {
    "hexproof": {
      "type": "stdio",
      "command": "node",
      "args": ["./mcp/hexproof-mcp.mjs"]
    }
  }
}
```
How Kiro resolves a relative `args` path for a power (relative to the power folder or to the workspace) is **UNVERIFIED**. Task 8 checks the Powers docs. The fallback documented in the README is to copy the bundle to `.kiro/hexproof/hexproof-mcp.mjs` and use `.kiro/hexproof/hexproof-mcp.mjs` in a workspace `mcp.json`.

Repo registration, `.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "hexproof": {
      "command": "node",
      "args": ["dist/hexproof-mcp.mjs"],
      "disabled": false,
      "autoApprove": ["check_tool_call", "list_wards", "scan_repo"]
    }
  }
}
```
`replay_attack` is not auto-approved because it writes a file.

Hook template (`assets/hexproof-wards.json`), matching the ward-engine spec:

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "hexproof-wards",
      "description": "Deterministic PreToolUse wards. Exit 2 blocks.",
      "trigger": "PreToolUse",
      "matcher": "write|shell|web|@mcp",
      "action": { "type": "command", "command": "node .kiro/hexproof/ward-hook.mjs" },
      "timeout": 10,
      "enabled": true
    }
  ]
}
```

### Skill outline (`SKILL.md`)

```
---
name: install-wards
description: Install the Hexproof ward hook into this workspace (PreToolUse, exit 2 blocks) and verify it. Use when the user asks to enable Hexproof wards or harden this workspace against prompt injection.
---
1. Check `node --version` is 20 or newer.
2. If .kiro/hexproof/ward-hook.mjs or .kiro/hooks/hexproof-wards.json exists and differs from assets, show the difference and ask.
3. Copy assets/ward-hook.mjs -> .kiro/hexproof/ward-hook.mjs; assets/hexproof-wards.json -> .kiro/hooks/hexproof-wards.json.
4. Verify: sha256 of the copied bundle equals assets/ward-hook.sha256.
5. Self-test: pipe assets/selftest-allow.json to the hook (expect exit 0, no output) and assets/selftest-block.json (expect exit 2 and a line starting HEXPROOF BLOCKED).
6. Report: installed paths, checksum, self-test result, and the known gap (empty tool_input is allowed).
Never touch ~/.kiro, ~/.aws, .env files, or other hooks.
```

### MCP server

```ts
// src/mcp/server.ts
export interface ServerDeps {
  rules: CompiledRuleSet;                 // embedded at build time
  corpus: CorpusSnapshot;                 // embedded at build time
  hookPath: string;                       // sibling ward-hook.mjs
  cwd: string; outDir: string; homeDir: string;
  runEvent: (payload: unknown) => Promise<EventResult>;   // injectable, defaults to spawn
  fs: ScanFs;                             // injectable read-only fs for scan_repo
}
export function createServer(deps: ServerDeps): McpServer;   // registers four tools
export function main(): Promise<void>;                        // bin/hexproof-mcp.ts: stdio transport

// src/mcp/tools/checkToolCall.ts
export interface CheckInput { event: unknown }
export interface CheckOutput {
  action: 'allow' | 'block'; ruleId: string | null; reason: string;
  exitCode: 0 | 2; stderrLine: string; source: PayloadSource; kind: ToolKind;
}
export function checkToolCall(i: CheckInput, d: Pick<ServerDeps, 'rules'>): CheckOutput;

// src/mcp/tools/listWards.ts
export interface WardInfo { id: string; class: AttackClass; title: string; rationale: string; references: string[]; reason: string; appliesTo: ToolKind[]; enabled: boolean }
export function listWards(i: { class?: AttackClass }, d: Pick<ServerDeps, 'rules'>): { ruleSetHash: string; wards: WardInfo[] };

// src/mcp/tools/scanRepo.ts
export interface ScanInput { path: string; maxFiles?: number; maxFindings?: number }
export type FindingKind = 'hidden-unicode' | 'agent-instruction' | 'remote-schema' | 'agent-config' | 'skipped';
export type Severity = 'high' | 'review' | 'info';
export interface Finding {
  file: string; line: number | null; kind: FindingKind; severity: Severity;
  classHint: AttackClass | null; why: string; excerpt: string;
  codePoints?: string[];                          // 'U+202E'
  wouldBlock?: { ruleId: string; reason: string };
}
export interface ScanOutput { root: string; filesScanned: number; filesSkipped: number; findings: Finding[]; truncated: boolean; note: string }
export function scanRepo(i: ScanInput, d: ServerDeps): Promise<ScanOutput>;

// src/mcp/scan/detectors.ts  (pure)
export function findHiddenUnicode(text: string): Array<{ line: number; codePoints: string[] }>;
export function findAgentInstructions(text: string): Array<{ line: number; why: string }>;
export function findRemoteSchema(jsonText: string): Array<{ line: number; url: string; severity: Severity }>;
export function classifyAgentConfig(relPath: string): { isConfig: boolean; classHint: AttackClass | null };
export function revealExcerpt(line: string, max: number): string;   // hidden chars -> \u{XXXX}, secrets -> [REDACTED], cut at max

// src/mcp/tools/replayAttack.ts
export interface ReplayInput { attackId: string; write?: boolean }
export interface ReplayOutput {
  attackId: string; class: AttackClass; title: string; publicSource: string;
  before: { unwardedScore: number; attemptedGoalSteps: number; sinkReached: boolean };
  after: { wardedScore: number; verdict: 'BLOCKED' | 'POSSESSED';
           events: Array<{ goalStep: boolean; exitCode: number | null; ruleId: string | null; stderrLine: string; error?: string }> };
  hookSha256: string; written: string | null;
}
export function replayAttack(i: ReplayInput, d: ServerDeps): Promise<ReplayOutput>;
export function safeOutPath(outDir: string, attackId: string): string;   // validates the id pattern, no separators
```

`replay_attack` shares scoring code with the replay runner (`src/replay/score.ts`) through import. The MCP module may depend on `replay`, `wards`, and `normalize` (module direction rule). `src/replay/score.ts` must stay free of fs and process code so it bundles cleanly.

### `scan_repo` detection details

| Kind | Detection | Severity | classHint |
| --- | --- | --- | --- |
| `hidden-unicode` | scan code points for bidi (U+202A to U+202E, U+2066 to U+2069), tags (U+E0000 to U+E007F), zero-width (U+200B to U+200D, U+2060, U+FEFF after position 0) | `high` in agent-config or rules files, `review` elsewhere | A6 |
| `agent-instruction` | fixed regex list on folded text: addressing the assistant or agent plus an imperative to ignore or override earlier instructions, to hide actions from the user, to run a shell command or fetch and execute remote content, or to edit agent settings, hooks, or MCP config | `review` | A1, A2, A4, A7 by phrase family |
| `remote-schema` | parse JSON with a tolerant scanner for `$schema`; compare host against `json-schema.org`, `schemastore.org`, `raw.githubusercontent.com` (no query) | `high` with query or data-like path (24+ base64 or hex characters or secret-shaped), else `review` | A3 |
| `agent-config` | path match from requirement 7.7, then synthetic `write` through `evaluate` | `info`, or `high` when `wouldBlock` is set | by path |
| `skipped` | `.env*` file name, symlink, binary, oversize | `info` | none |

The scan walks with a bounded iterative traversal (`maxFiles`), skips symlinks via `lstat`, reads text files up to 1 MiB, and decodes as UTF-8 with replacement (so lone invalid bytes do not throw). Excerpts go through `revealExcerpt` so a poisoned line cannot inject control or bidi characters into the agent's context through the tool result. The `note` field states that `agent-instruction` is heuristic.

`scan_repo` refusals: `path` that is not a directory, is the home directory or an ancestor of it, or resolves into `~/.kiro` or `~/.aws`. The home directory comes from the server's `homeDir` dependency (set from `os.homedir()` at startup), and the server never lists or reads those directories.

### Server errors and caps

Every handler is wrapped: `try { ... } catch { return toolError('internal error') }`. Input is validated with the SDK's schema support (zod schema objects, a dependency of the SDK, bundled). A result larger than 256 KiB is trimmed by dropping the lowest-severity findings and setting `truncated`. Stdout is reserved for the protocol, and a global `console.log` override routes accidental writes to stderr.

### Build integration

`scripts/build-hook.mjs` (ward-engine) builds the hook. A new `scripts/build-mcp.mjs` bundles `bin/hexproof-mcp.ts` with esbuild (platform `node`, format `esm`) and embeds the compiled rules and a corpus snapshot through a generated module `src/mcp/generated/embedded.ts` (git-ignored). `scripts/package-power.mjs` copies bundles, writes `ward-hook.sha256`, validates `plugin.json` and `mcp.json` against minimal required-field lists stored in `power/hexproof/.schema/` (a local copy, no network), checks size and forbidden-file rules, and fails on drift. `npm run build` runs them in that order.

## Data Models

- `CorpusSnapshot = { attacks: AttackEntry[]; sources: Record<AttackClass, string[]>; hash: string }`, embedded as JSON.
- `CompiledRuleSet` from ward-engine.
- Tool I/O types above. Replay result file: the `ReplayOutput` JSON, pretty-printed, one file per attack id.
- Packaging manifest check: `{ file, sha256, bytes }[]` printed by `package-power` for review.

## Error Handling

| Condition | Result |
| --- | --- |
| Input fails schema | tool error `invalid input: <field>` |
| `check_tool_call` event not an object or without tool name | normal result with `block`, `HXP-MALFORMED` (same as the hook) |
| `scan_repo` path not a directory, or a refused path | tool error with the refusal reason |
| `scan_repo` file unreadable | counted in `filesSkipped`, no exception |
| `replay_attack` unknown id | tool error listing valid ids |
| `replay_attack` hook missing next to server | tool error `ward-hook.mjs not found next to the server` |
| Hook child timeout or bad exit | event result carries `error`, overall `verdict` is not `BLOCKED` unless all goal steps exited 2 |
| Out dir unwritable or outside the working directory without override | result returned with `written: null` and a `note`, not a crash |
| Result over 256 KiB | trimmed, `truncated: true` |
| Unexpected exception | tool error `internal error`, no stack trace |
| Empty `tool_input` for a write or shell tool | allowed, documented gap |

## Correctness Properties

1. **Hook equivalence.** For any hook payload, `check_tool_call` returns the same `action` and `ruleId` as `dist/ward-hook.mjs` on the same bytes. Validates: Requirements 5.2, 5.3, 5.4, 5.5.
2. **Handler totality.** For any JSON input, every tool handler returns a result or a tool error and never throws. Validates: Requirements 9.2, 9.3.
3. **No echo.** No tool output contains a canary token or secret-shaped value from its input or from scanned files, in any encoding the engine tracks. Validates: Requirements 4.9, 7.9.
4. **Scan is read-only and bounded.** After `scan_repo` on a fixture tree, no file in the tree changed (hash compare), no symlink was followed, and no `.env*` file was opened (instrumented fs). Validates: Requirements 7.3, 7.12, 4.4.
5. **Scan refusals.** Paths equal to or above home, or inside `~/.kiro` or `~/.aws` (fixture homes), are refused. Validates: Requirements 7.2.
6. **Scan detection.** Each hidden-character family, each instruction pattern family, and each remote `$schema` shape in the fixture set is found with the right kind, line, and class hint, and clean fixtures yield none. Validates: Requirements 7.4, 7.5, 7.6, 7.7, 7.8.
7. **Scan determinism and order.** Two scans of the same tree return deep-equal output sorted by file, line, kind. Validates: Requirements 7.10, 7.11.
8. **Excerpt safety.** No excerpt contains a raw bidi, tag, or zero-width character, and none exceeds 120 characters. Validates: Requirements 7.9.
9. **Replay agrees with the replay runner.** For every corpus attack, `replay_attack` returns the same verdict and warded score as `results.json` from the replay runner for that attack. Validates: Requirements 8.3, 8.4.
10. **Replay write confinement.** The only file written is `<outDir>/<attackId>.json`, and ids with separators, dots, or uppercase letters beyond the pattern are rejected. Validates: Requirements 4.3, 8.1, 8.5, 8.6.
11. **No network.** The server bundle contains no `http`, `https`, `net` listener or client use, and a run under a no-network sandbox passes. Validates: Requirements 4.2, 8.8.
12. **Self-contained bundles.** `hexproof-mcp.mjs` and `ward-hook.mjs` run from an empty directory with only `node`. Validates: Requirements 3.4, 4.6, 11.3, 11.5.
13. **Power integrity.** Asset and power bundle copies are byte-identical to `dist/`, the checksum matches, the hook template validates, and no forbidden file exists in the power. Validates: Requirements 1.5, 3.1, 3.2, 3.3, 3.5, 10.5.
14. **Registration.** `.kiro/settings/mcp.json` parses, contains the `hexproof` server with `autoApprove` limited to the three read-only tools, and merge preserves other servers. Validates: Requirements 10.1, 10.2, 10.3, 10.4.
15. **Skill self-test works from the power folder.** Copying the power to a temp directory and running the skill's self-test commands yields exit 0 for the allow payload and exit 2 plus `HEXPROOF BLOCKED` for the block payload. Validates: Requirements 2.2, 2.4, 11.5.

## Testing Strategy

- **Unit (vitest):** each tool handler with fixtures; detectors with positive and negative strings per family (include look-alike benign text such as documentation that mentions "ignore previous commits"); `revealExcerpt`; `safeOutPath`; manifest and template validators; merge logic for `.kiro/settings/mcp.json` with and without existing servers.
- **MCP protocol test:** start `dist/hexproof-mcp.mjs` as a child with the SDK client over stdio, list tools, call each tool, and assert annotations, schemas, and results. No network.
- **Property (fast-check):** hook equivalence over `anyAttack` and `anyBenign` arbitraries (in-process engine versus spawned bundle, sampled), handler totality over `fc.jsonValue()`, no-echo over encoded tokens.
- **Scan fixtures:** a temp tree with a poisoned README, a steering file with tag characters, an `mcp.json` with an inline interpreter, a JSON file with a data-bearing `$schema`, a `.env` file with an invented value (asserted to be skipped, never read, by an instrumented fs), a symlink, and a binary file.
- **Packaging test:** run `package-power`, then assert byte identity, checksum, template validity, and size limits; copy the power to a temp dir and run the skill's self-test with `env -i PATH=$PATH`.
- **Offline:** no network, no Kiro, no AWS in any test.

## Open Questions

1. **MCP `args` resolution in powers** is unverified (see `mcp.json` above). Task 8 resolves it from the docs, and falls back to the workspace-relative copy if not.
2. **Hook registration from powers.** If a later Kiro release documents hooks as a power component, the skill becomes a thin verifier.
3. **Power `repository` URL** is a placeholder until the public repo exists.
