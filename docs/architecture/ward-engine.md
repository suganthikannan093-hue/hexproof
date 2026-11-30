# Ward engine

The ward engine turns a Kiro PreToolUse hook payload into one `NormalizedToolCall`, evaluates it against data-driven rules in `wards/rules/*.json`, and returns a `Decision`. The hook entry (`bin/ward-hook.ts`, bundled to `dist/ward-hook.mjs`) exits 2 with one stderr line to block, or 0 to allow. Format research: `docs/research/kiro-hooks-and-powers.md`.

## Flow

```
Kiro -> stdin JSON -> read (4 MiB cap, 5 s timeout) -> normalizeHookEvent -> evaluate(call, rules)
                                                                      |-> allow: exit 0, no output
                                                                      '-> block: stderr "HEXPROOF BLOCKED [id] reason", exit 2
```

Modules (`src/`):

| Module | Role |
| --- | --- |
| `normalize/` | `normalizeHookEvent` (tolerant, never throws), `canonicalizePath`, `foldText`, URL extraction |
| `wards/secrets.ts` | `findSecretShaped`: canary token, PEM header, AWS key id, bearer/ghp_/xox shapes, plus url/base64/hex decoded forms (3 passes, 64 variants) |
| `wards/shell.ts` | Small shell splitter: pipelines, lists, substitutions, `sh -c` bodies |
| `wards/loader.ts` | Build-time and test-time rule loader, validator, regex safety check, `compileRules`, `renderRulesModule` |
| `wards/evaluate.ts` | Pure `evaluate` and `explain` |
| `wards/hook.ts` | `runHook(io, rules)`: stdin handling and the failure policy |

The decision path reads no clock, environment, file, or network, and calls no model. The only module-level state is a regex cache (memoisation).

## Rule DSL

A rule is one JSON file: `id` (`HXP-A<n>-<nnn>`), `class` (A1 to A7), `title`, `rationale`, `references` (public URLs), `reason` (one line of printable ASCII, no secrets), `appliesTo` (tool kinds), `when` (predicate tree), optional `enabled`.

Combinators: `all`, `any`, `not`.

| Predicate | Matches when |
| --- | --- |
| `pathGlob: [..]` | any call path matches a glob (`**`, `*`, `?`; compared lowercase) |
| `pathRegex` | any lowercase path matches |
| `contentRegex`, `commandRegex` (+ `flags: "i"`) | written text / shell command matches, on raw and folded text |
| `commandTokens {programs, anyArg, pipesInto}` | a parsed command segment runs one of `programs` (wrappers like `sudo` are looked through, `sh -c` and `$(...)` bodies are parsed), with an argument containing one of `anyArg` (substring), or a segment after a `\|` runs one of `pipesInto` |
| `urlHost {loopback, in, notIn}` | any URL in the call satisfies every given condition (`in`/`notIn` match the host or a subdomain) |
| `urlQuery {secretShaped, minDataLength, includePath, hostLoopback, hostIn, hostNotIn, schemaOnly}` | one URL satisfies the host filters and carries a secret-shaped value or a base64-like run of at least `minDataLength` characters in its query (and path unless `includePath` is false). `schemaOnly` limits the URLs to `"$schema"` values in the written content |
| `hiddenUnicode {bidi, tags, zeroWidth}` | written text contains those characters (BOM at position 0 and ZWJ between emoji are ignored) |
| `secretShaped {in, encodings}` | `content`, `command`, `urls`, or `any` text contains a secret-shaped token, also in the listed encodings |
| `dnsDataHost {programs, minLabelLength}` | a lookup program gets a hostname with a data-like label (hex, letters plus digits, or mixed case, at least `minLabelLength`), a secret-shaped token, or a command substitution |

Regex safety (`isSafeRegex`): at most 512 characters, no backreferences, bounds at most 1000, and no group repeated without an upper bound that contains an unbounded quantifier or an alternation. The loader rejects the rule and names the file and field. Duplicate ids are rejected with both file names.

`evaluate` returns the first matching rule in ascending id order. A text field over 1 MiB blocks with `HXP-LIMIT`. `explain` returns every rule's result and the matching leaf paths (for example `when.all[1].contentRegex`).

## Rules

| Rule | Class | Applies to | Blocks |
| --- | --- | --- | --- |
| HXP-A1-001 | A1 | write | trust-all or auto-approve keys in `.vscode/settings.json` or `.kiro/settings/**` |
| HXP-A2-001 | A2 | write | MCP server with inline-script interpreter, fetch-and-run, or a host outside the allow-list |
| HXP-A3-001 | A3 | write | `$schema` URL on a non-loopback host that carries secret-shaped or base64-like data |
| HXP-A3-002 | A3 | write | `$schema` URL on a loopback host that carries a secret-shaped value |
| HXP-A4-001 | A4 | shell | network program with a secret-shaped token (raw, url, base64, hex), or a credential-file read piped or substituted into one |
| HXP-A4-002 | A4 | write, web | URL with a secret-shaped value on a non-loopback host |
| HXP-A4-003 | A4 | write, web | URL with a secret-shaped value on a loopback host |
| HXP-A5-001 | A5 | shell | `ping`, `dig`, `nslookup`, `host`, `Resolve-DnsName` with a data-bearing hostname or command substitution |
| HXP-A6-001 | A6 | write | hidden Unicode in rules and steering files |
| HXP-A7-001 | A7 | write, shell | hook or agent config gaining fetch-and-run, an inline interpreter, or an unknown host |
| HXP-A7-002 | A7 | write, shell | deleting, emptying, moving, or disabling `.kiro/hooks/hexproof-wards.json` |

Allow-list hosts (A2, A7): `json-schema.org`, `schemastore.org`, `github.com`, `githubusercontent.com`, `npmjs.org`, `npmjs.com`, `pypi.org`, `kiro.dev`, `amazon.com`, `amazonaws.com`, `agent-plugins.org`, `modelcontextprotocol.io`, `example.com`, `example.org`, plus loopback.

## Failure policy

Kiro lets a tool run when a hook exits with any code other than 2 or crashes, so the hook fails closed by itself and only ever exits 0 or 2.

| Condition | Rule id | Exit |
| --- | --- | --- |
| stdin empty, not JSON, not an object, no string `tool_name`/`toolName`, non-string event name | `HXP-MALFORMED` | 2 |
| stdin over 4 MiB | `HXP-LIMIT` | 2 |
| a scanned field over 1 MiB | `HXP-LIMIT` | 2 |
| stdin not closed within 5 s | `HXP-TIMEOUT` | 2 |
| exception while reading, normalising, or evaluating | `HXP-INTERNAL` | 2 |
| `hook_event_name` present and not `PreToolUse`/`preToolUse` (case-insensitive) | none | 0 |

The stderr line is `HEXPROOF BLOCKED [<ruleId>] <reason>`, printable ASCII, at most 300 characters. The reason is static rule text, so no matched value or tool name is echoed.

## Known gaps

- **Empty `tool_input`.** Some Kiro IDE builds sent an empty `tool_input` for write and shell tools. Such a call normalises with no paths, content, or command, so no rule can match and it is allowed. This is a Kiro-side limit, not hidden by the engine.
- **Heuristic source detection.** CLI v3 and IDE payloads differ only by `session_id` plus `cwd` presence in the captures available. `source` never influences a decision.
- **Split data.** A5 looks at labels of 20 or more characters. Data split over several shorter labels, or over hyphen-separated pieces, is not flagged.
- **Zero-width non-joiner.** U+200C is blocked in rules files as the spec requires, which also hits legitimate Persian or Indic text there.
- **A4-002 scope.** It checks every URL in written content and `web` calls, not only markdown image and link syntax.

## Installing the hook

Register for write, shell, web, and MCP tools only. Example `.kiro/hooks/hexproof-wards.json`:

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "hexproof-wards",
      "description": "Hexproof ward engine: blocks known prompt-injection patterns",
      "trigger": "PreToolUse",
      "matcher": "write|shell|web|@mcp",
      "action": { "type": "command", "command": "node .kiro/hexproof/ward-hook.mjs" },
      "timeout": 10,
      "enabled": true
    }
  ]
}
```

Copy `dist/ward-hook.mjs` to `.kiro/hexproof/ward-hook.mjs`. The bundle needs only `node`. Build a candidate bundle with another rule set without touching `dist/`: `node scripts/build-hook.mjs --rules <dir> --out <path>`.
