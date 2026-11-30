# Warden agent hook point

The ward forge can ask the `warden` Kiro custom agent for a rule proposal when the deterministic templates are not enough. The agent is outside the decision path. Its output is untrusted data: the forge validates it with the same loader and runs the same gate as for a template proposal. No origin gets a shortcut, and no LLM judgment is ever accepted in place of a check.

No test calls Kiro. The templates work offline, so the agent path is optional.

## Role

The warden reads one request file, thinks about a rule for the gap, and writes one proposal file. It does not edit `wards/rules/`, the corpus, or the specs through this path. The repo-scoped development agent in `.kiro/agents/warden.json` is a broader helper. For `forge request` work, use it only to read the request and write the proposal file.

## Inputs: `forge-request.json`

Written by `npm run forge -- request --record <record.json> [--out <path>]`. Default path: `arena/forge/forge-request.json` (git-ignored). Building it calls no model and no network.

| Field | Content |
| --- | --- |
| `record` | The possession record (attack id, class, public source, the unblocked events). |
| `classRules` | The current rules of the record's class. |
| `dsl` | A one-line summary of every predicate type the rule DSL accepts. |
| `benignCategories` | The benign corpus categories the rule must not block. |
| `gate` | The ordered gate checks: schema, allowlist, coverage, monotonic, benign, property. |
| `instructions` | The short list of rules for the proposal. |

## Output: the proposal file

```json
{
  "action": "extend",
  "ruleFile": "hxp-a4-001.json",
  "rule": { "id": "HXP-A4-001", "class": "A4", "title": "...", "rationale": "...", "references": ["https://..."], "reason": "...", "appliesTo": ["shell"], "when": { } },
  "origin": "warden",
  "notes": "one or two sentences for the human reviewer"
}
```

Apply it with `npm run forge -- apply --record <record.json> --proposal <proposal.json> [--dry-run]`.

## How the forge treats the file

- Only `action`, `ruleFile`, `rule`, and `notes` are read. Other keys are ignored. `origin` is forced to `warden`.
- `ruleFile` must be exactly `<rule id lowercase>.json`. A path, a traversal, or any other name is rejected, so the only file written for the rule is `wards/rules/<ruleId>.json`.
- `rule` goes through `validateRule`, the same loader every rule uses (unsafe regexes are rejected).
- `notes` has control and hidden characters stripped and is capped at 500 characters. It is stored in the report only. It is never executed and never followed.
- The proposal then passes the full gate. A proposal for another class, a disabled rule, a rule with no approved reference, a rule that narrows an old one, or a rule that blocks a benign event is rejected, and nothing is written.
- The requirement appended to the threat model says `Origin: warden-proposed, gate-verified.`

Kiro's custom agent file format was not re-verified in this change, so no new agent file was added. The existing `.kiro/agents/warden.json` is unchanged.
