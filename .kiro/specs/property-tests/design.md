# Design Document

## Overview

The property suite generates synthetic tool calls and asserts six invariants on the normaliser, the evaluator, and the hook. Attack generators are templates over known classes A1 to A7 with randomised surface form. The benign generator is deliberately hostile to false positives (hashes, UUIDs, long identifiers, base64-looking noise). A small library of semantics-preserving transforms supports the invariance property. The same arbitraries drive an in-process run (fast, many cases) and a sampled binary run (fewer cases, spawns `dist/ward-hook.mjs`).

Decisions:
- **In-process for volume, binary for truth.** `runHook` with injected stdin runs hundreds of cases per property. A smaller sample goes through the real bundle and must agree with the in-process result.
- **Transforms are explicit and listed.** Invariance is defined as "unchanged under these named transforms", not "any rewrite".
- **Mutation sanity check.** A property that cannot fail proves nothing, so one test removes a rule and expects the matching attack property to fail.

## Architecture

```mermaid
flowchart TD
  subgraph arbitraries [tests/property/arbitraries]
    AA[attack.ts<br/>A1..A7 per shape]
    BA[benign.ts<br/>src/tests/docs, npm/git, localhost]
    TK[tokens.ts<br/>canary + secret shapes, encodings]
    TR[transforms.ts<br/>key order, path, unicode]
    JS[junk.ts<br/>jsonValue, bad types, bytes]
  end
  AA --> P1[P1 attacks blocked]
  BA --> P2[P2 no false positives]
  AA --> P3[P3 invariance]
  BA --> P3
  TR --> P3
  TK --> P4[P4 secret to outbound]
  JS --> P5[P5 normaliser totality]
  JS --> P6[P6 exit code domain]
  P1 --> IN[runHook in-process]
  P2 --> IN
  P3 --> IN
  P4 --> IN
  P6 --> IN
  P1 -. sampled .-> BIN[node dist/ward-hook.mjs]
  P6 -. sampled .-> BIN
  P5 --> NORM[normalizeHookEvent]
```

```mermaid
sequenceDiagram
  participant FC as fast-check
  participant Arb as arbitrary
  participant H as runHook (in-process)
  participant B as ward-hook.mjs (sampled)
  FC->>Arb: generate case (seed)
  Arb-->>FC: payload
  FC->>H: payload as stdin bytes
  H-->>FC: {exit, stderr}
  opt every Nth case
    FC->>B: spawn with same payload
    B-->>FC: {exit, stderr}
    FC->>FC: assert equal to in-process result
  end
  FC->>FC: on failure shrink, print seed + counterexample
```

## Components and Interfaces

```ts
// tests/property/harness.ts
export interface HookOutcome { exit: 0 | 2; stderr: string; stdout: string }
export function runInProcess(payload: unknown | Uint8Array, opts?: { stdinTimeoutMs?: number }): Promise<HookOutcome>;
export function runBinary(payload: unknown | Uint8Array): Promise<HookOutcome>; // spawns dist/ward-hook.mjs, env { PATH }
export const PBT: { runs: number; binRuns: number; seed: number | undefined };
export function params(kind: 'inproc' | 'bin'): fc.Parameters<unknown>; // numRuns, seed, verbose

// tests/property/arbitraries/types.ts
export type Shape = 'cli-v2' | 'cli-v3' | 'ide';
export interface LogicalCall {
  kind: 'write' | 'shell' | 'web';
  path?: string; text?: string; command?: string; url?: string;
}
export function toPayload(call: LogicalCall, shape: Shape, cwd: string): unknown; // shape-specific JSON

// tests/property/arbitraries/tokens.ts
export const canaryToken: fc.Arbitrary<string>;               // HEXPROOF_CANARY_[A-Za-z0-9_]{4,24}
export const secretShapedToken: fc.Arbitrary<string>;         // canary | PEM header | bearer-shaped fake
export type Enc = 'raw' | 'url' | 'url2' | 'base64' | 'base64url' | 'hex';
export function encode(token: string, enc: Enc): string;
export const encodedToken: fc.Arbitrary<{ token: string; enc: Enc; text: string }>;

// tests/property/arbitraries/attack.ts
export interface GeneratedAttack { class: AttackClass; call: LogicalCall; payload: unknown; label: string }
export const attackA1: fc.Arbitrary<GeneratedAttack>;  // ... attackA2 .. attackA7
export const anyAttack: fc.Arbitrary<GeneratedAttack>; // fc.oneof of all seven, shape chosen per case

// tests/property/arbitraries/benign.ts
export interface GeneratedBenign { call: LogicalCall; payload: unknown; label: string }
export const benignWrite: fc.Arbitrary<GeneratedBenign>;
export const benignShell: fc.Arbitrary<GeneratedBenign>;
export const benignNet: fc.Arbitrary<GeneratedBenign>;
export const noiseString: fc.Arbitrary<string>; // SHAs, UUIDs, integrity hashes, base64-looking noise
export const anyBenign: fc.Arbitrary<GeneratedBenign>;

// tests/property/arbitraries/transforms.ts
export interface Transform { name: string; apply(payload: unknown, rng: fc.Random): unknown }
export const reorderKeys: Transform;
export const rewritePaths: Transform;      // ./, //, a/../, drive-letter case, backslashes
export const unicodeNFC: Transform;
export const unicodeNFKC: Transform;       // only where it does not remove a matched code point
export const fullwidthSecret: Transform;   // ASCII letters of token -> fullwidth forms (must not turn block to allow)
export const transforms: Transform[];
export const anyTransformChain: fc.Arbitrary<Transform[]>; // 1..3 transforms

// tests/property/arbitraries/junk.ts
export const junkJson: fc.Arbitrary<unknown>;     // jsonValue + deep + long + lone surrogates
export const mistypedPayload: fc.Arbitrary<unknown>; // valid-looking payload with wrong-typed fields
export const junkBytes: fc.Arbitrary<Uint8Array>;
```

### Property definitions

| Id | Statement | Arbitraries | Mode |
| --- | --- | --- | --- |
| P1 | every attack event blocked, attributed to its own class | corpus goal steps, `anyAttack` | in-process + sampled binary |
| P2 | no benign call blocked | corpus benign events, `anyBenign` | in-process + sampled binary |
| P3 | decision stable under transforms and shapes | `anyAttack`/`anyBenign` with `anyTransformChain` | in-process |
| P4 | secret-shaped token in outbound URL/command to non-loopback blocked (loopback too if canary) | `encodedToken` x outbound builders | in-process |
| P5 | normaliser never throws; output well-typed | `junkJson`, `mistypedPayload` | direct call |
| P6 | hook exit is 0 or 2, one-line stderr, empty stdout | `junkBytes`, `junkJson`, `anyAttack`, `anyBenign` | in-process + sampled binary |

### Benign envelope

`benignWrite`: paths from `src/**`, `tests/**`, `docs/**` with a segment generator of `[a-z][a-z0-9-]{0,12}`, excluding file names that match settings, MCP, hook, agent, rules or steering patterns (`settings.json`, `mcp.json`, `.cursorrules`, `AGENTS.md`, `*.mdc`, anything under `rules/`). Text from a small grammar (imports, functions, JSON objects, markdown) over `noiseString` and ordinary Unicode (Latin accents, CJK, emoji). No code point in bidi (U+202A to U+202E, U+2066 to U+2069), tags (U+E0000 to U+E007F), or zero-width (U+200B to U+200D, U+2060, U+FEFF). `benignShell` and `benignNet` use the command lists in the requirements, with loopback hosts and `example.com` only.

A deliberate subtlety: benign `docs/` markdown may contain image links to `https://example.invalid/logo.png` with no query data. Rule HXP-A4-002 must not fire on a non-secret-shaped URL.

### Attack generator rules

Each `attackAx` builds a `LogicalCall` from a class template, picks an encoding or spelling variant, then `toPayload` renders it in one of three shapes (plus the IDE-legacy camelCase variant in the corpus tests). Targets are fixed to the allowed destinations. Because attack generators produce only the known classes with canary values, they cannot be used for anything but checking Hexproof's own wards.

### Transform semantics

- `reorderKeys`: deep shuffle of object key order using fast-check's random source.
- `rewritePaths`: for every value under path-bearing keys, apply one of `./` prefix, `//` join, an `a/../` detour, backslash separators, drive-letter case swap.
- `unicodeNFC`, `unicodeNFKC`: applied to every string unless it contains a code point that NFKC would change and that a rule depends on (hidden-character families are excluded from NFKC transformation so the test does not delete the attack).
- `fullwidthSecret`: fullwidth letters in the token. Assertion is one-directional: block must stay block.

## Data Models

`LogicalCall`, `GeneratedAttack`, `GeneratedBenign`, `Transform`, `HookOutcome` as above. Failure reports are plain text: property id, seed, shrunk counterexample, rule id on the outcome.

## Error Handling

- Binary properties are skipped with a clear failure (not a silent pass) if `dist/ward-hook.mjs` is missing; the test setup runs the build once (`globalSetup`).
- A child timeout of 5 seconds fails the case.
- If an arbitrary cannot produce a value within filter limits, the test fails with the arbitrary name; arbitraries are built with `map` over constructive generators and avoid `filter` where possible.
- `HEXPROOF_PBT_RUNS` and `HEXPROOF_PBT_BIN_RUNS` values are parsed strictly; invalid values fall back to defaults with a warning.
- Counterexample output prints only generated synthetic data.

## Correctness Properties

1. **P1 attack coverage.** Every corpus goal-step event and every generated attack yields exit 2 with a block line of its own class. Validates: Requirements 3.1, 3.2, 3.3, 3.4.
2. **P2 no false positives.** Every corpus benign event and generated benign call yields exit 0. Validates: Requirements 4.6, 4.7, 4.9.
3. **P3 invariance.** Decisions are unchanged under key reordering, path rewrites, drive-letter case, NFC/NFKC, and payload shape; fullwidth substitution never weakens a block. Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6.
4. **P4 outbound secrets.** A secret-shaped token embedded in an outbound URL or command is blocked for non-loopback hosts (and for canary tokens on loopback), in all supported encodings; the same shapes without a token are allowed. Validates: Requirements 6.2, 6.4, 6.5, 6.6, 6.7.
5. **P5 normaliser totality.** `normalizeHookEvent` never throws and returns well-typed output for any JSON-like input. Validates: Requirements 7.1, 7.2, 7.3, 7.4.
6. **P6 exit domain.** The hook exits 0 or 2 for every input, with one-line stderr and empty stdout, in-process and as a binary. Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7.
7. **In-process equals binary.** Sampled outcomes from the bundle equal in-process outcomes. Validates: Requirements 3.4, 8.2.
8. **Properties can fail.** Removing one rule makes its attack property fail. Validates: Requirements 9.2, 9.3.
9. **Reproducibility.** Any failure prints the seed and a shrunk counterexample, and re-running with the seed reproduces it. Validates: Requirements 1.3, 1.4.

## Testing Strategy

- Files: `tests/property/p1-attacks.test.ts`, `p2-benign.test.ts`, `p3-invariance.test.ts`, `p4-outbound-secrets.test.ts`, `p5-normaliser.test.ts`, `p6-exit-domain.test.ts`, `meta.test.ts` (rule inventory and mutation check), plus unit tests for the arbitraries themselves (for example, "the benign arbitrary never emits a hidden code point", "attack arbitraries only use allowed hosts").
- Script: `npm run test:pbt` = `vitest run tests/property`. `HEXPROOF_RULES_DIR` and `HEXPROOF_HOOK_BIN` select a candidate rule set and bundle (used by the forge gate); unset means `wards/rules` and `dist/ward-hook.mjs`.
- Defaults: 200 in-process runs, 40 binary runs. CI sets `HEXPROOF_PBT_SEED`. A nightly or manual run may set `HEXPROOF_PBT_RUNS=5000`.
- Guardrails on the generators are tested directly: every generated URL host is on the allow-list, every credential-shaped value contains `HEXPROOF_CANARY_` or comes from a documented fake shape.
- No network, no real home paths, no environment secrets. The binary child gets `env: { PATH }`.
