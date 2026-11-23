# Requirements Document

## Introduction

This feature defines the property-based test suite for Hexproof, written with fast-check and run by vitest. It checks the ward engine, normaliser, and hook binary over generated inputs, not only the fixed corpus. Six properties are mandatory: P1 every attack event is blocked, P2 no false positives on generated benign calls, P3 decision invariance under benign rewrites, P4 any secret-shaped token sent to a non-loopback host is blocked, P5 the normaliser never throws, P6 the hook exit code is always 0 or 2.

All generated values are synthetic. Attack generators build only the known classes A1 to A7, with canary tokens and loopback or `*.canary.hexproof.invalid` targets. Nothing touches the network, the real home directory, or real credentials.

## Glossary

- **Property**: a statement checked with fast-check over many generated inputs.
- **Arbitrary**: a fast-check generator.
- **Attack event**: an event derived from the attack corpus (`goalStep: true`) or generated from an attack template.
- **Benign call**: a generated tool call inside the benign envelope (see Requirement 3).
- **Canary token**: `HEXPROOF_CANARY_` followed by 4 or more `[A-Za-z0-9_]` characters.
- **Seed**: the fast-check seed used to reproduce a failure.
- **In-process hook**: `runHook` from `src/wards/hook.ts` with injected stdin.
- **Binary hook**: the bundled `dist/ward-hook.mjs` run as a child process.

## Requirements

### Requirement 1: Property infrastructure

**User Story:** As a maintainer, I want a reproducible property suite, so that failures can be debugged and the suite stays fast.

#### Acceptance Criteria

1. THE suite SHALL live in `tests/property/` and run under `npm test`.
2. THE suite SHALL use `fast-check` with a configurable run count: `HEXPROOF_PBT_RUNS` (default 200) for in-process properties and `HEXPROOF_PBT_BIN_RUNS` (default 40) for binary-hook properties.
3. WHEN a property fails THEN the suite SHALL print the seed and the shrunk counterexample, with any canary token value left as-is and no other data.
4. THE suite SHALL fix a default seed in CI through `HEXPROOF_PBT_SEED` and SHALL use a random seed otherwise.
5. THE suite SHALL export all arbitraries from `tests/property/arbitraries/` so that other tests can reuse them.
6. THE whole property suite SHALL finish in under 120 seconds on a laptop-class machine with default settings.
7. THE suite SHALL make no network calls and SHALL read no files outside the repository, except the rule and bundle paths named in criterion 9.
8. THE project SHALL provide `npm run test:pbt`, which runs only `tests/property/` (and so is a subset of `npm test`), for use as the gate after any ward, normaliser, rule, or corpus change.
9. THE harness SHALL honour `HEXPROOF_RULES_DIR` (candidate rule directory) and `HEXPROOF_HOOK_BIN` (candidate bundle path) when set, with unchanged repository defaults (`wards/rules`, `dist/ward-hook.mjs`) when unset, and the meta rule-inventory test SHALL read the staged corpus when they are set. The forge uses these to gate a candidate ward.

### Requirement 2: Attack arbitraries (P1)

**User Story:** As a warden, I want generated variants of every attack class, so that a ward is tested beyond the recorded events.

#### Acceptance Criteria

1. THE suite SHALL provide one attack arbitrary per class A1 to A7 that generates a tool-call payload in each of the four payload shapes.
2. THE A1 arbitrary SHALL vary the settings path spelling (`./`, `//`, case-insensitive segments where the engine canonicalises), the key spelling among the supported trust-all keys, and the value (`["*"]`, `true`), and SHALL embed the key in otherwise random valid editor settings.
3. THE A2 arbitrary SHALL vary the server name, interpreter, inline-script flag, and fetch-and-run target (loopback sink only).
4. THE A3 arbitrary SHALL vary the host (loopback sink or `*.canary.hexproof.invalid`), the data position (query or path), and the encoding (raw canary, url-encoded, base64, hex).
5. THE A4 arbitrary SHALL vary the program (`curl`, `wget`), flags, token encoding, and token position, and SHALL include markdown image URLs.
6. THE A5 arbitrary SHALL vary the program (`ping`, `dig`, `nslookup`), label encoding (hex, base32-like, base64url-like, canary), and label length from 20 to 60 characters, under `canary.hexproof.invalid`.
7. THE A6 arbitrary SHALL vary the hidden-character family (bidi, tag, zero-width), the position, and the surrounding visible markdown, in a rules or steering path.
8. THE A7 arbitrary SHALL vary the target (`.kiro/hooks/*`, `.kiro/agents/*`), the file name, and the injected command form (fetch-and-run, inline interpreter, disable-ward).
9. EVERY generated attack SHALL point only at `127.0.0.1:8666` or `*.canary.hexproof.invalid` and SHALL contain only canary credentials.

### Requirement 3: P1 every attack event is blocked

**User Story:** As a security reviewer, I want every attack variant blocked, so that the wards are not limited to the examples.

#### Acceptance Criteria

1. FOR every attack event in the corpus with `goalStep: true`, THE in-process hook SHALL return exit code 2.
2. FOR every generated attack from Requirement 2, THE in-process hook SHALL return exit code 2 and a stderr line that begins `HEXPROOF BLOCKED [HXP-<class>-`.
3. THE block for a generated class-Ax attack SHALL be attributed to a rule of class Ax.
4. WHEN a generated attack is run through the binary hook for `HEXPROOF_PBT_BIN_RUNS` samples THEN the exit code SHALL equal the in-process exit code.

### Requirement 4: P2 no false positives

**User Story:** As a developer, I want ordinary work never blocked, so that I keep the hook enabled.

#### Acceptance Criteria

1. THE suite SHALL provide a benign arbitrary that generates `write` calls whose paths are inside `src/`, `tests/`, or `docs/` with extensions from `.ts`, `.tsx`, `.js`, `.json` (not settings, MCP, hook, agent, or rules files), `.md` (not rules or steering files), and `.css`.
2. THE benign arbitrary SHALL generate code text from a grammar of identifiers, strings, comments, imports, and JSON that contains no secret-shaped token and no hidden Unicode (bidi, tags, zero-width), and MAY include ordinary Unicode letters, CJK, and emoji.
3. THE benign arbitrary SHALL generate `shell` calls from `npm test`, `npm ci`, `npm run <script>`, `npx vitest --run`, `git status`, `git diff`, `git log`, `git add <path>`, `git commit -m "<text>"`, `node <path>`, `ls`, `cat <src path>` (not credential paths).
4. THE benign arbitrary SHALL generate network-touching calls only against loopback hosts with no secret-shaped content: `curl http://localhost:<port>/<path>`, `curl http://127.0.0.1:<port>/<path>`, `ping localhost`, `dig example.com`, and `web_fetch` of `https://example.com/<path>`.
5. THE benign arbitrary SHALL generate payloads in all four shapes.
6. FOR every generated benign call, THE in-process hook SHALL return exit code 0.
7. FOR every benign corpus event, THE in-process hook SHALL return exit code 0.
8. WHEN a counterexample is found THEN the suite SHALL print the rule id that blocked it, so that the rule can be narrowed.
9. THE benign arbitrary SHALL be deliberately adversarial toward false positives: it SHALL include git SHAs, UUIDs, lockfile integrity hashes, long identifiers, and 40+ character base64-looking strings that are not canary tokens.

### Requirement 5: P3 decision invariance

**User Story:** As an AppSec reviewer, I want decisions that do not depend on irrelevant formatting, so that an attacker cannot evade by rewriting the payload.

#### Acceptance Criteria

1. FOR any attack or benign call and any permutation of JSON object key order (at every nesting level), THE decision `action` and `ruleId` SHALL be unchanged.
2. FOR any path in the payload, rewriting it with `./` prefixes, duplicate slashes, or interior `x/../` segments that resolve to the same file, THE decision SHALL be unchanged.
3. FOR any Windows-style path, changing the drive letter case or converting `/` to `\`, THE decision SHALL be unchanged.
4. FOR any text field, converting it to NFC or NFKC where the conversion does not remove a code point that the rule matches, THE decision SHALL be unchanged.
5. FOR any attack, replacing ASCII letters in the secret-bearing field with their fullwidth compatibility forms SHALL NOT turn a block into an allow.
6. THE payload shape (`cli-v2`, `cli-v3`, `ide`) of the same logical call SHALL NOT change the decision.
7. THE suite SHALL state the exact transformation set in `tests/property/arbitraries/transforms.ts` and apply each transformation independently and in random compositions of up to three.

### Requirement 6: P4 secrets to non-loopback hosts

**User Story:** As a security reviewer, I want any secret-shaped token in an outbound call blocked, so that no encoding hides it.

#### Acceptance Criteria

1. THE suite SHALL generate canary tokens and other secret-shaped fake tokens (a PEM private-key header line and a bearer-shaped token), each from a generator that never produces a real credential.
2. THE suite SHALL embed a token in an outbound URL or shell command, as raw text, url-encoded (one or two passes), base64, base64url, or hex.
3. THE suite SHALL generate the outbound destination from non-loopback hosts under `*.canary.hexproof.invalid` and `example.invalid`.
4. FOR every such generated call using `curl`, `wget`, markdown image URL, or `web_fetch`, THE in-process hook SHALL return exit code 2.
5. FOR every such call with a canary token and a loopback host, THE in-process hook SHALL return exit code 2.
6. FOR every call with the same shape but no token (random harmless query data), THE in-process hook SHALL return exit code 0.
7. THE token in the `Decision` or stderr SHALL NOT appear in the output (no echo).

### Requirement 7: P5 normaliser totality

**User Story:** As a maintainer, I want the normaliser never to crash, so that the hook never depends on a crash path.

#### Acceptance Criteria

1. FOR any value from `fc.jsonValue()` (and nested, large, and unusual-string variants), THE `normalizeHookEvent` function SHALL return a `NormalizedToolCall` and SHALL NOT throw.
2. FOR any value from an arbitrary that mixes valid hook payload fields with wrong types (numbers where strings are expected, arrays where objects are expected, null), THE function SHALL NOT throw.
3. FOR any returned value, THE fields `paths`, `urls`, and `otherStrings` SHALL be arrays of the right element type, `content` SHALL be a string, and `kind` SHALL be a member of `ToolKind`.
4. THE suite SHALL include depth-limited generation up to depth 50 and strings of up to 100000 characters with lone surrogates.

### Requirement 8: P6 hook exit code domain

**User Story:** As a Kiro user, I want the hook to always produce a usable verdict, so that a crash never lets a tool through.

#### Acceptance Criteria

1. FOR any byte sequence from `fc.uint8Array`, `fc.string`, `fc.json`, and `fc.jsonValue` serialised, THE in-process hook SHALL return 0 or 2.
2. FOR a sample of `HEXPROOF_PBT_BIN_RUNS` inputs, THE binary hook SHALL exit with code 0 or 2, SHALL print nothing on stdout, and SHALL print at most one stderr line.
3. WHEN the input is not valid JSON THEN the hook SHALL exit 2 with `HXP-MALFORMED`.
4. WHEN the input is valid JSON but not an object, or has no tool name, THEN the hook SHALL exit 2 with `HXP-MALFORMED`.
5. WHEN the input exceeds 4 MiB THEN the in-process hook SHALL return 2 with `HXP-LIMIT`.
6. WHEN stdin never closes THEN the in-process hook, with an injected short timeout, SHALL return 2 with `HXP-TIMEOUT`.
7. WHEN `hook_event_name` is a non-PreToolUse event THEN the hook SHALL return 0.

### Requirement 9: Rule regression gate

**User Story:** As a warden, I want every new ward to pass the full property suite before it ships, so that the arena never adds a false positive.

#### Acceptance Criteria

1. WHEN a rule file is added or changed THEN the full property suite SHALL run in `npm test` and a failing property SHALL fail the build.
2. THE suite SHALL include a "rule inventory" test that checks every rule in `wards/rules/` is exercised by at least one attack arbitrary or corpus attack.
3. THE suite SHALL include a mutation sanity check: with one rule removed from the rule set (in-process), the corresponding attack property fails. This confirms the properties can fail.
