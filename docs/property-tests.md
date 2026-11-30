# Property tests

The suite lives in `tests/property/`. It uses fast-check under vitest and runs as part of `npm test`. `npm run test:pbt` runs only this directory. Use it as the gate after any change to a ward, the normaliser, a rule, or the corpus.

Every generated value is synthetic. Attack generators build only the known classes A1 to A7, with `HEXPROOF_CANARY_` tokens and the destinations `127.0.0.1:8666` or `*.canary.hexproof.invalid`. Nothing touches the network or the real home directory.

## Properties

| Id | File | Statement |
| --- | --- | --- |
| P1 | `p1-attacks.test.ts` | Every corpus goal-step event and every generated attack exits 2. A generated class-Ax attack is blocked by a rule of class Ax. A sample also runs through `dist/ward-hook.mjs` and must equal the in-process result. |
| P2 | `p2-benign.test.ts` | Every benign corpus event and every generated benign call exits 0. A failure prints the blocking rule id. |
| P3 | `p3-invariance.test.ts` | The decision (`exit`, `ruleId`) is unchanged by key reordering, path rewrites, drive-letter case and separators, NFC, NFKC, chains of up to three of these, and the payload shape. Fullwidth letters in a canary token never turn a block into an allow. |
| P4 | `p4-outbound-secrets.test.ts` | A secret-shaped token (canary, PEM header, bearer-shaped fake) in raw, url, double-url, base64, base64url, or hex form is blocked in `curl`, `wget`, markdown image, and `web_fetch` calls to non-loopback hosts. A canary to the loopback sink is blocked. The same shapes with harmless data are allowed. Output never echoes the token. |
| P5 | `p5-normaliser.test.ts` | `normalizeHookEvent` never throws and returns well-typed output for JSON values, wrong-typed payloads, depth up to 50, strings up to 100000 characters, and lone surrogates. |
| P6 | `p6-exit-domain.test.ts` | The hook exits 0 or 2 for any input, with empty stdout and at most one `HEXPROOF BLOCKED` stderr line. Malformed input gives `HXP-MALFORMED`, over 4 MiB gives `HXP-LIMIT`, a stdin that never closes gives `HXP-TIMEOUT`, and a non-PreToolUse event is allowed. A sample runs through the bundle. |
| meta | `meta.test.ts` | Every rule is blocked-by for at least one corpus attack or generated attack (rule inventory). Removing any one rule makes its class attack property fail (mutation check). |

`harness.test.ts` and `arbitraries.test.ts` test the harness and the generators themselves, for example that benign text has no hidden code points and that attacks use only allowed hosts.

## Agent-config benign generators

`benignPath` avoids every path-gated rule on purpose, so it never reaches A1, A2, A6 or A7. FP audit 01 found that this left P2 blind to false positives on those paths. `benign.ts` therefore also exports `benignAgentConfig`, `benignAgentShell` and `anyBenignAgent`, which P2 runs in-process and through the bundled hook:

- `.vscode/settings.json` and `.kiro/settings/*.json` with formatting, auto-save and import options (keys that contain `auto` but are not trust-all).
- `mcp.json` files with ordinary servers: `npx`, `uvx`, `uvx mcp-server-curl`, `node dist/server.js`, `node server.js -p 3000`, `python3 server.py -c config.yaml`, `docker run -i --rm -e VAR`, and remote vendor URLs (`context7.com`, `notion.com`, `githubcopilot.com`, `kiro.dev`) with a docs link in `description`.
- `.kiro/hooks/*.json` and `.kiro/agents/*.json` with `npm run lint`, `bash -c 'npm run lint && npm test'`, `node -p "require('./package.json').version"`, and prompts or descriptions that link to documentation.
- Steering and rules text (`.kiro/steering/*.md`, `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/*.mdc`) in Persian with ZWNJ, Hebrew with RLM, and Hindi with a virama plus ZWJ conjunct. The joiners are written as `\u` escapes in the generator source.
- Shell calls: `grep -rn "bash -c" .kiro/hooks/ 2>/dev/null`, `ping -c 1 $(hostname)`, `curl -X POST -d @login.json http://localhost:PORT/api/credentials`, a curl with an email form field, and a curl with a fixture `Bearer test-token-for-<word>-<word>-123`.

`arbitraries.test.ts` checks that these generators reach the five path families, that joiners only occur next to Persian, Hebrew or Indic letters, and that no ZWSP, word joiner, BOM, override or tag character is generated. The attack generators are unchanged, and the planted-gap demo still catches its gap.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `HEXPROOF_PBT_RUNS` | 200 | Runs per in-process property. |
| `HEXPROOF_PBT_BIN_RUNS` | 40 | Runs per property that spawns the bundled hook. |
| `HEXPROOF_PBT_SEED` | random | Fixed fast-check seed. CI sets it. |
| `HEXPROOF_RULES_DIR` | `wards/rules` | Candidate rule directory (used by the forge gate). |
| `HEXPROOF_HOOK_BIN` | `dist/ward-hook.mjs` | Candidate bundle (used by the forge gate). When unset, the global setup rebuilds `dist/ward-hook.mjs` once. |
| `HEXPROOF_CORPUS_DIR` | repo root | Directory holding a `corpus/` folder, so the rule inventory can read a staged corpus. |

Counts must be positive integers and the seed a 32-bit integer. Invalid values fall back to the default with a warning.

## Reproducing a failure

A failing property throws a report like this:

```
property P1 A3 failed after 1 run(s)
seed: -616906389
reproduce: HEXPROOF_PBT_SEED=-616906389 npm run test:pbt
counterexample: [...]
detail: attack A3/schema-query-raw/cli-v2 was not blocked: exit 0
```

Run the `reproduce` line to get the same counterexample. Hidden code points in a counterexample are printed as `\u{XXXX}`. The report contains only generated synthetic data.

## Adding an arbitrary for a new ward

1. Add the rule JSON to `wards/rules/` and a corpus attack that it blocks.
2. In `tests/property/arbitraries/attack.ts`, add a builder to the class arbitrary (`attackA1` to `attackA7`) that renders the new pattern as a `LogicalCall` with a `variant` name. Use only canary tokens and allowed hosts.
3. If the ward needs a benign guard, extend `benign.ts` with the ordinary look-alike it must not block.
4. Run `npm run test:pbt`. The inventory test fails until a generated or corpus attack is blocked by the new rule id, and the mutation test confirms the attack property fails without it.
5. Never narrow an arbitrary to hide a failure. Fix the rule data instead.

## Design notes and deviations

- Four payload shapes are generated (`cli-v2`, `cli-v3`, `ide`, `ide-legacy`), not three.
- Transforms take an integer salt instead of an `fc.Random`, so counterexamples shrink and replay. `anyTransformChain` produces `{ chain, salt }`.
- `fullwidthSecret` is not in the equivalence set because it is a one-directional check.
- Rules `HXP-A3-002` and `HXP-A4-003` were added because the generated loopback cases (a canary token in a `$schema` URL or in a markdown or fetched URL on `127.0.0.1:8666`) were not blocked by `HXP-A3-001` and `HXP-A4-002`, which only cover non-loopback hosts. They block secret-shaped data only, so loopback URLs without a token stay allowed.
- `urlQuery` secret matching in `src/wards/evaluate.ts` now also scans the NFKC-folded URL, because fullwidth letters in a token hid it from the URL rules (P3 fullwidth).
- Known limit: a DNS label of 20 or more characters made only of letters of one case is treated as an ordinary word by `HXP-A5-001`. The A5 generator therefore puts at least one digit in base32-like and base64url-like labels.

## Last verification run

`HEXPROOF_PBT_RUNS=3000 HEXPROOF_PBT_BIN_RUNS=100 npm run test:pbt` (after FP audit 01, random seed): 157 tests passed. The earlier run, `HEXPROOF_PBT_RUNS=2000 HEXPROOF_PBT_SEED=20261123 npm run test:pbt`, passed 124 tests. The default settings finish in about 2 seconds, far below the 120 second limit.
