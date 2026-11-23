---
inclusion: fileMatch
fileMatchPattern: "src/wards/**"
---

# Ward engine rules

- A ward decision is a **deterministic, pure function** of the normalised event and the loaded rule set. No LLM, network, clock, randomness, filesystem reads, or environment lookups in the decision path.
- Every rule has: `id`, attack `class` (A1 to A7), `rationale`, at least one public `references` URL, and a `reason` string.
- A block is **exit code 2** plus **one line on stderr** beginning `HEXPROOF BLOCKED`, for example `HEXPROOF BLOCKED [HXP-A1-001] agent settings must not trust all commands`. Stderr carries the whole reason. Stdout is empty.
- Allow is exit 0 with no output.
- Any internal failure (exception, malformed input, oversize input, timeout on stdin) is a block with exit 2. The hook never exits with another code.
- Wards **must not block the benign corpus**. The no-false-positive property test is mandatory and gates every rule change. When a rule blocks a benign event, narrow the rule; never delete the benign event.
- Regexes in rules must be linear-time safe (no nested quantifiers, bounded repetition). The rule loader rejects unsafe patterns.
- Matching scans both the raw text and a folded form (NFKC, hidden characters made visible). Never rely on raw-only matching.
- Rules are data in `wards/rules/*.json`. Adding a ward means adding data plus a corpus attack and a replay test, not new engine code, unless a new predicate type is genuinely required.
