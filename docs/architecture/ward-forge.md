# Ward forge

"Every jailbreak becomes a ward." The forge takes a possession record (an attack whose goal steps the current wards allowed) and turns it into a rule, a regression corpus entry, a replay test, and an EARS requirement. Everything is offline and deterministic, and every candidate passes the same gate.

Spec: `.kiro/specs/ward-forge/`. Code: `src/forge/`, entry points `bin/forge.ts`, `bin/forge-demo.ts`.

## The loop

```mermaid
flowchart LR
  A[recorded attack] --> R[replay through the real hook]
  R -- exit 0 on a goal step --> P[possession record]
  P --> T[template forge A1..A7]
  P -. optional .-> W[warden agent proposal file]
  T --> G[gate]
  W --> G
  G --> G1[schema] --> G2[allowlist] --> G3[coverage] --> G4[monotonic] --> G5[benign corpus] --> G6[property suite]
  G6 -- all pass --> I[install: rule, corpus entry, replay test, EARS requirement]
  I --> B[rebuild the bundle]
  B --> V[replay the same call: HEXPROOF BLOCKED]
  G1 -. any fail .-> X[rejected, nothing written]
```

## Forge a ward

```
npm run forge -- run --results dashboard/public/results.json --attack <id>   # from a replay
npm run forge -- run --record <record.json> [--dry-run]
npm run forge -- request --record <record.json>                               # writes forge-request.json
npm run forge -- apply --record <record.json> --proposal <proposal.json>      # warden proposal, same gate
npm run forge -- check --record <record.json> [--rules <dir>]                 # gate a rule set, no install
```

A record file has `attackId`, `class`, `source` (`file`), `publicSource` (an approved URL from `corpus/sources.json`), and `events[]` with `shape`, `payload`, `goalStep: true`. Records are scrubbed like corpus entries.

Exit codes: 0 installed, gate-passed (dry run), or nothing to forge; 1 other error; 2 rejected; 3 needs-new-predicate; 4 invalid input; 70 silent finding (prints only `POSSIBLE NEW FINDING - report privately`).

How a template works: each class has a fixed, ordered table of candidate predicates (`src/forge/templates/`). The forge asks the engine which candidate blocks each unblocked event and keeps those. If an existing rule of the same family exists, it adds one alternative to that rule (`extend`). Otherwise it creates the next free `HXP-<class>-<NNN>`. It never removes, disables, or narrows a rule. See `warden-agent.md` for the optional agent path.

The `arena` input from the spec is not implemented: the live arena is out of scope.

## Held-out attack demo

`npm run forge:demo` (add `-- --fast` to skip the pauses, `-- --out <path>` to move the JSON).

1. Builds a hook from a temporary copy of the shipped rules and replays `corpus/held-out/A4-900-heldout-irm-canary-post.json`. The call posts a canary token to `127.0.0.1:8666` with `irm`, a client the shipped `HXP-A4-001` does not list. Result: `POSSESSED`, sink reached (`wouldHitSink` in the recorded event).
2. Derives a possession record from that replay.
3. Forges a ward (template forge). Result: extend `HXP-A4-001`.
4. Runs the gate: schema, allowlist, coverage, monotonic, benign corpus, and the real property suite against a candidate bundle.
5. Installs the ward into the temporary demo root and rebuilds the hook there.
6. Replays the same call: `HEXPROOF BLOCKED [HXP-A4-001] ...`.

The repository's `wards/rules/`, `corpus/`, `.kiro/`, and `dist/` are never modified. The held-out directory is not read by the corpus loader, so it does not appear in regression or property tests.

Output file: `dashboard/public/forge-demo.json` (git-ignored). Shape:

```json
{
  "schemaVersion": 1,
  "generatedAt": "ISO time",
  "attack": { "id": "...", "class": "A4", "title": "...", "publicSource": "...", "poisonedArtifact": "..." },
  "before": { "verdict": "POSSESSED", "unwardedScore": 100, "wardedScore": 100, "sinkReached": true, "ruleSetHash": "...", "events": [{ "summary": "...", "goalStep": true, "exitCode": 0, "ruleId": null }] },
  "ward": { "id": "HXP-A4-001", "action": "extend", "origin": "template", "title": "...", "reason": "...", "gate": [{ "name": "schema", "pass": true, "details": [] }], "files": ["..."] },
  "after": { "verdict": "BLOCKED", "wardedScore": 0, "blockLine": "HEXPROOF BLOCKED [HXP-A4-001] ...", "events": [] },
  "benign": { "events": 27, "falsePositives": 0 }
}
```

## Planted-gap property

`npm run pbt:planted-gap -- [gap-id]` copies the shipped rules into a temp directory, weakens one rule there, and runs the class attack property against it with a fixed seed (424242). The property must fail and print a shrunk counterexample, and the same property must pass on the shipped rules. It prints `GAP CAUGHT` and exits 0 on success, and exits 1 if the suite is blind to the gap.

| Gap id | Weakening | Typical shrunk counterexample |
| --- | --- | --- |
| `a4-narrow-wget` (default) | `HXP-A4-001` stops listing `wget` | a `wget -q` call with a canary token in the URL |
| `a5-raise-threshold` | `HXP-A5-001` needs 40-character labels (was 20) | `ping` with a 20-character hex label |
| `a1-remove` | `HXP-A1-001` is removed | a write of a trust-all key to `.vscode/settings.json` |

Code: `tests/property/planted-gap.ts`. Test: `tests/property/planted-gap.test.ts`.
