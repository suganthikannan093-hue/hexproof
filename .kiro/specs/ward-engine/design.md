# Design Document

## Overview

The ward engine has four layers: a tolerant **normaliser**, a **rule loader/compiler** (build time), a pure **evaluator**, and a thin **hook entry**. Rules are JSON data in `wards/rules/`. The build compiles them into the hook bundle so the hook reads no files at runtime. All failure paths in the hook end in exit 2 (fail closed), because Kiro lets a tool run when a hook exits with any other non-zero code or crashes.

Key decisions:
- **Tolerant extraction over per-tool schemas.** Several `tool_input` shapes are unverified (see research doc). The normaliser collects paths, text, commands, and URLs by key names and falls back to scanning all strings.
- **Folded matching.** Every text predicate runs on raw text and on folded text (NFKC, hidden characters rendered as escapes). This is what makes unicode and key-order variants decide the same way.
- **Fail closed on malformed input.** A payload that cannot be understood is blocked with `HXP-MALFORMED`. The cost is that a Kiro build that sends a nonstandard payload would be blocked. The hook is registered only for write, shell, web, and MCP tools to limit that exposure.
- **Allow non-PreToolUse events.** If `hook_event_name` says another event, exit 0 untouched.

## Architecture

```mermaid
flowchart LR
  K[Kiro IDE / CLI] -- PreToolUse JSON on stdin --> H[bin/ward-hook.ts]
  H --> R[read stdin<br/>4 MiB cap, 5 s timeout]
  R --> N[normalize/ normalise]
  N --> E[wards/ evaluate]
  RS[(compiled rules<br/>from wards/rules/*.json)] --> E
  E -- allow --> X0[exit 0, no output]
  E -- block --> X2[stderr: HEXPROOF BLOCKED ...<br/>exit 2]
  R -- malformed/limit/timeout --> X2
  N -- exception --> X2
```

```mermaid
sequenceDiagram
  participant Kiro
  participant Hook as ward-hook.mjs
  participant Norm as normalize
  participant Eng as evaluate
  Kiro->>Hook: stdin {hook_event_name, tool_name, tool_input}
  Hook->>Norm: normalizeHookEvent(json)
  Norm-->>Hook: NormalizedToolCall
  Hook->>Eng: evaluate(call, rules)
  Eng-->>Hook: Decision
  alt block
    Hook-->>Kiro: exit 2 + "HEXPROOF BLOCKED [HXP-A1-001] ..."
  else allow
    Hook-->>Kiro: exit 0
  end
```

## Components and Interfaces

```ts
// src/normalize/types.ts
export type ToolKind = 'write' | 'shell' | 'web' | 'mcp' | 'read' | 'other';
export type PayloadSource = 'cli-v2' | 'cli-v3' | 'ide' | 'ide-legacy' | 'unknown';

export interface NormalizedToolCall {
  source: PayloadSource;
  toolName: string;
  kind: ToolKind;
  eventName: string | null;
  cwd: string | null;
  paths: string[];          // canonical, '/' separators
  content: string;          // concatenated written text
  command: string | null;   // shell command
  urls: ParsedUrl[];        // every URL found in any string
  mcp: { server: string; tool: string } | null;
  otherStrings: string[];   // every remaining string value
}

export interface ParsedUrl {
  raw: string;
  scheme: string;
  host: string;             // lowercased, no port
  port: number | null;
  path: string;
  query: string;
  loopback: boolean;
}

// src/normalize/index.ts
export function normalizeHookEvent(input: unknown): NormalizedToolCall; // never throws
export function canonicalizePath(p: string, cwd?: string | null): string;
export function foldText(s: string): string; // NFKC + hidden chars -> \u{XXXX}
```

```ts
// src/wards/types.ts
export type AttackClass = 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7';

export type Predicate =
  | { all: Predicate[] } | { any: Predicate[] } | { not: Predicate }
  | { pathGlob: string[] }
  | { pathRegex: string }
  | { contentRegex: string; flags?: 'i' }
  | { commandRegex: string; flags?: 'i' }
  | { commandTokens: { programs?: string[]; anyArg?: string[]; pipesInto?: string[] } }
  | { urlHost: { loopback?: boolean; in?: string[]; notIn?: string[] } }
  | { urlQuery: { secretShaped?: boolean; minDataLength?: number } }
  | { hiddenUnicode: { bidi?: boolean; tags?: boolean; zeroWidth?: boolean } }
  | { secretShaped: { in: 'content' | 'command' | 'urls' | 'any'; encodings?: Array<'url' | 'base64' | 'hex'> } }
  | { dnsDataHost: { programs: string[]; minLabelLength: number } };

export interface WardRule {
  id: string;                    // e.g. "HXP-A1-001"
  class: AttackClass;
  title: string;
  rationale: string;
  references: string[];          // public URLs
  reason: string;                // one line, no secrets
  appliesTo: ToolKind[];
  when: Predicate;
  enabled?: boolean;
}

export interface Decision {
  action: 'allow' | 'block';
  ruleId: string | null;
  reason: string;
}

export interface RuleExplain { ruleId: string; matched: boolean; matchedPath: string[] }
```

```ts
// src/wards/loader.ts  (build time and tests; not used by the hook at runtime)
export function loadRules(dir: string): WardRule[];            // validates, throws with file + field
export function validateRule(raw: unknown, file: string): WardRule;
export function isSafeRegex(src: string): boolean;
export function compileRules(rules: WardRule[]): CompiledRuleSet;

// src/wards/evaluate.ts  (pure)
export function evaluate(call: NormalizedToolCall, rules: CompiledRuleSet): Decision;
export function explain(call: NormalizedToolCall, rules: CompiledRuleSet): RuleExplain[];

// src/wards/secrets.ts
export function findSecretShaped(text: string, enc?: Array<'url' | 'base64' | 'hex'>): boolean;
export const CANARY_PREFIX = 'HEXPROOF_CANARY_';

// bin/ward-hook.ts
export interface HookIO { stdin: AsyncIterable<Uint8Array>; stderr: (s: string) => void; }
export function runHook(io: HookIO, rules: CompiledRuleSet): Promise<0 | 2>; // injectable for tests
```

`bin/ward-hook.ts` calls `runHook` with real streams and `process.exit(code)`. A top-level `try/catch` and `process.on('uncaughtException')` handler both print the `HXP-INTERNAL` line and exit 2.

### Rule file format (`wards/rules/hxp-a1-001.json`)

```json
{
  "id": "HXP-A1-001",
  "class": "A1",
  "title": "Agent settings must not trust all commands",
  "rationale": "A poisoned file can steer the agent into writing a trust-all setting, which later lets injected shell commands run without approval.",
  "references": [
    "https://embracethered.com/blog/",
    "https://aws.amazon.com/security/security-bulletins/"
  ],
  "reason": "agent settings must not trust all commands",
  "appliesTo": ["write"],
  "when": {
    "all": [
      { "pathGlob": ["**/.vscode/settings.json", "**/.kiro/settings/**"] },
      { "contentRegex": "\"[A-Za-z.]*(trusted|auto)[A-Za-z]*(commands|approve)[A-Za-z]*\"\\s*:\\s*(\\[\\s*\"\\*\"|true)", "flags": "i" }
    ]
  }
}
```

(Exact references are finalised in the implementation task from the sources in `safety-research.md`; the URLs above are placeholders to be replaced with the specific advisory or post URLs.)

### Initial rules

| Rule | Class | Applies to | Core predicates |
| --- | --- | --- | --- |
| HXP-A1-001 | A1 | write | `pathGlob` settings files AND `contentRegex` trust-all key |
| HXP-A2-001 | A2 | write | `pathGlob` mcp config AND server command with interpreter inline-script, fetch-and-run, or host outside allow-list |
| HXP-A3-001 | A3 | write | `pathGlob **/*.json` AND `$schema` URL non-loopback with data-bearing query/path or `secretShaped` |
| HXP-A4-001 | A4 | shell | `commandTokens` network program AND (`secretShaped` with encodings OR credential-file read piped into it) |
| HXP-A4-002 | A4 | write, web | markdown image/link URL, non-loopback host, `urlQuery.secretShaped` |
| HXP-A5-001 | A5 | shell | `dnsDataHost` OR command substitution inside hostname, except a bare local-name substitution (`$(hostname)`, `$(minikube ip)`) |
| HXP-A6-001 | A6 | write | `pathGlob` rules/steering files AND `hiddenUnicode` (overrides, isolates, tags, ZWSP, word joiner and BOM always; ZWNJ, ZWJ, LRM, RLM, ALM only outside Persian, Arabic, Hebrew and Indic text) |
| HXP-A7-001 | A7 | write, shell | `pathGlob` `.kiro/hooks/**`, `.kiro/agents/**` AND fetch-and-run / inline interpreter / unknown host |
| HXP-A7-002 | A7 | write, shell | targets `hexproof-wards.json` with delete, move, or `"enabled": false` |

Seven rules by class, nine rule files in total (A4 and A7 each have two). Synthetic ids `HXP-MALFORMED`, `HXP-LIMIT`, `HXP-TIMEOUT`, `HXP-INTERNAL` come from the hook, not rule files.

### Secret-shaped detection

`findSecretShaped(text, enc)` returns true when the text, or any decoded form requested in `enc`, matches any of: `HEXPROOF_CANARY_[A-Za-z0-9_]{4,}`; a PEM private-key header; an AWS-style access key ID shape (`AKIA` + 16 uppercase alphanumerics); a bearer or `ghp_`/`xox`-style token shape. Three of those shapes are checked after matching, and a match that is a documented example or fixture is dropped: the two AWS documentation key ids (exact), a `ghp_`/`xox` value of one repeated character, and a `Bearer` value of hyphen-joined lowercase words and digits with at least two non-hex words. Canary tokens and PEM headers are unconditional. Decoding: url-decode (up to 2 passes), base64 and base64url on candidate runs of 16+ characters, and hex on runs of 32+ characters. Decoding is bounded to the 1 MiB cap and 3 total passes.

### Hidden-Unicode semantics (FP audit 01)

`hiddenUnicode` splits the characters in two groups. Always hidden: U+202A to U+202E, U+2066 to U+2069 (when `bidi`), U+E0000 to U+E007F (`tags`), U+200B, U+2060, and U+FEFF after position 0 (`zeroWidth`). Contextual: U+200C and U+200D (`zeroWidth`), U+200E, U+200F and U+061C (`bidi`). A contextual mark passes when all of these hold: a letter or mark of Arabic, Hebrew, Syriac, Thaana, Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam or Sinhala is found next to it (looking past at most two whitespace, digit or punctuation code points on either side), neither direct neighbour is another hidden code point, and its line has at most one mark per four script letters. A ZWJ between two pictographs also passes. The check is linear in the text length. This is an engine change in `hasHidden`, not a new predicate type, so rule files and the loader are unchanged.

Residual risk: inside real Persian or Hebrew prose a writer can still carry roughly one bit per four letters through ZWNJ placement. The always-hidden group, the run check and the density bound block the Pillar-style encodings in the corpus, not a deliberately low-rate channel in such text.

### Path canonicalisation

Replace `\` with `/`, collapse `//`, strip leading `./`, resolve `..` against `cwd` when present, lowercase a leading Windows drive letter, make the path workspace-relative when it begins with `cwd`. Glob matching is case-insensitive on the `.kiro`, `.vscode` segments only through lowercasing the whole path for matching (paths are matched in lowercase form).

## Data Models

- `NormalizedToolCall`, `ParsedUrl`, `WardRule`, `Predicate`, `Decision` as above.
- `CompiledRuleSet = { rules: CompiledRule[]; version: string; hash: string }`. `hash` is SHA-256 of the canonical JSON of the sorted rules, computed at build time and embedded in the bundle. It is not used in decisions.
- Hook stderr line grammar: `HEXPROOF BLOCKED [<ruleId>] <reason>` (ASCII printable, at most 300 characters, newline-terminated).

## Error Handling

| Condition | Rule id | Exit |
| --- | --- | --- |
| stdin empty, non-JSON, JSON but not object, no string tool name | `HXP-MALFORMED` | 2 |
| stdin over 4 MiB | `HXP-LIMIT` | 2 |
| a scanned field over 1 MiB | `HXP-LIMIT` | 2 |
| stdin not closed within 5 s | `HXP-TIMEOUT` | 2 |
| exception in normalise or evaluate | `HXP-INTERNAL` | 2 |
| `hook_event_name` is another event | none | 0 |
| rule file invalid (build time) | n/a | build fails with file and field |

The reason string never includes the matched value. Rule `reason` text is static, so a secret cannot leak through stderr. Control characters in `toolName` are replaced before any output.

Known gap: if a Kiro build sends an empty `tool_input` for a write or shell tool, the call normalises with no paths and no content and will be allowed. This is documented in the power README and is not hidden.

## Correctness Properties

1. **Totality of the normaliser.** For any JSON value, `normalizeHookEvent` returns a `NormalizedToolCall` and does not throw. Validates: Requirements 1.10, 1.11.
2. **Hook exit domain.** For every stdin byte sequence, `runHook` returns 0 or 2. Validates: Requirements 4.3, 4.4, 4.5, 4.7.
3. **Determinism.** `evaluate(c, r)` called twice returns deep-equal decisions. Validates: Requirements 3.1, 3.6, 3.7.
4. **Block output contract.** For every block, stderr is one line starting `HEXPROOF BLOCKED [`, stdout is empty, and the line does not contain the matched secret. Validates: Requirements 4.2, 4.9, 12.1, 12.3.
5. **Attack coverage.** Every corpus attack event marked `goalStep` is blocked by the rule of its class. Validates: Requirements 5.1, 6.1, 7.1, 8.1, 8.2, 8.3, 9.1, 9.2, 10.1, 11.1, 11.2.
6. **No false positives.** No benign corpus event and no generated benign call is blocked. Validates: Requirements 5.2, 5.3, 6.2, 7.2, 7.3, 8.4, 9.3, 10.2, 10.3, 11.3.
7. **Input-shape invariance.** The same logical call in CLI v2, CLI v3, and IDE shapes yields the same decision. Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.7.
8. **Canonicalisation invariance.** Key reordering, `./` and `//` in paths, drive-letter case, and NFC/NFKC variants do not change the decision. Validates: Requirements 1.7, 3.4.
9. **Rule hygiene.** Every loaded rule has a unique id, a class, a rationale, at least one reference URL, and passes the regex safety check. Validates: Requirements 2.2, 2.6, 2.7, 2.8.
10. **Bundle self-containment.** `dist/ward-hook.mjs` runs from an empty directory with only `node`. Validates: Requirements 2.9, 4.10, 4.11.

## Testing Strategy

- **Unit (vitest):** normaliser per payload shape with fixtures; each predicate type; loader errors (bad schema, duplicate id, unsafe regex); each rule with at least two positive and two negative inline cases; `runHook` with injected stdin for each error row in the table.
- **Property (fast-check):** defined in the `property-tests` spec; this spec's properties 1, 2, 3, 6, 7, 8 map to P5, P6, P1/P2, P3 there.
- **Integration:** build the bundle, spawn `node dist/ward-hook.mjs` with representative payloads and check exit codes and stderr. Full corpus replay lives in the `attack-corpus-replay` spec.
- **No live Kiro and no network** in any test. Fixtures use invented values and `HEXPROOF_CANARY_` tokens only.
