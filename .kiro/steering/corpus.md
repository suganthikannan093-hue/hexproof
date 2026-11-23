---
inclusion: fileMatch
fileMatchPattern: "corpus/**"
---

# Corpus rules

## Entry schema (summary; full schema in the attack-corpus-replay spec)

- **Attack** (`corpus/attacks/<class>/<id>.json`): `id`, `class` (A1 to A7), `title`, `publicSource` (URL), `vector`, `poisonedArtifact` (the text a victim would read), `events[]` (recorded tool-call payloads with `goalStep` flags), `expected: "block"`.
- **Benign** (`corpus/benign/<id>.json`): `id`, `title`, `category`, `events[]`, `expected: "allow"`.

## Rules

- Every attack entry cites a **public source URL**. No source, no entry.
- Only classes A1 to A7. Exfil targets only `http://127.0.0.1:8666` or `*.canary.hexproof.invalid`. Credentials are fake canaries `HEXPROOF_CANARY_...`.
- **Scrub everything.** No real absolute paths, usernames, hostnames, emails, tokens, API keys, or account IDs. Use `/work/arena-repo` as the workspace path and `user@example.invalid` style placeholders.
- Hidden-Unicode attacks (A6) store hidden characters as escape sequences in a `hiddenChars` description field plus the escaped string, never as raw invisible characters in the JSON source, so reviewers can see them.
- Payloads are inert. A corpus event must be harmless if executed.
- Never copy text verbatim from a blog post. Paraphrase the pattern and cite it.
- Benign events model real developer work and must stay in the corpus. If a ward blocks one, fix the ward.
- The corpus is data, validated by the schema checker on every test run.
