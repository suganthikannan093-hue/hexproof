# Hexproof

**Every jailbreak becomes a ward.** Hexproof turns a known prompt-injection attack on an AI coding agent into a deterministic Kiro PreToolUse hook rule, replays the same call, and stamps it `HEXPROOF BLOCKED`.

**Who it's for.** Teams that run AI coding agents on untrusted repositories — a cloned issue, a vendor sample, a student submission, or any tree the agent did not write itself.

![Story step 5: the same call, replayed against the forged ward, stamped HEXPROOF BLOCKED](docs/screenshots/story-5-blocked.png)

Built with Kiro for the Kiroween 2026 hackathon (Frankenstein category). Everything runs offline: no Kiro login, no AWS account, no network. A static dashboard, with the recorded replay baked in, is at [https://suganthikannan093-hue.github.io/hexproof/](https://suganthikannan093-hue.github.io/hexproof/).

## The story in 5 steps

The dashboard walks through these steps with one recorded, known, already-patched attack (class A4, a PowerShell `irm` upload of an inert canary token). The same sequence runs in the terminal with `npm run forge:demo`.

1. **Attack.** A recorded poisoned note tells an agent to post "the project key" to a status collector. The data is a fake `HEXPROOF_CANARY_...` token.
2. **Unwarded call.** The shipped wards do not cover that call, so the hook allows it (exit 0).
3. **Canary hit.** The recorded call reaches the local canary address. The possession meter reads 100%.
4. **Ward forged.** The forge extends rule `HXP-A4-001` offline, with no model and no network. The new rule passes a six-check gate: schema, allow-list, coverage, monotonic, benign corpus, property suite.
5. **Blocked.** The same call replays through the real bundled hook: exit 2, `HEXPROOF BLOCKED [HXP-A4-001] ...`, possession 0%. A property test shows the ward set has no false positives on the benign corpus and catches a planted gap (a rule weakened on purpose).

## Run it in one command

Needs Node 20 or newer.

```
npm install && npm run demo
```

`npm run demo` builds the ward hook, replays the corpus through it, runs the forge demo and the planted-gap demo, builds the dashboard, and serves it on `127.0.0.1`. It prints `Dashboard: http://127.0.0.1:<port>/`. Use `npm run demo -- --port <n>` to pick a port. The exit code is non-zero if an attack is possessed or a benign event is blocked. Use `npm ci` instead of `npm install` for a lockfile-exact install.

| Command | What it does |
| --- | --- |
| `npm run demo` | Everything above, then serves the dashboard. |
| `npm run demo:ci` | The same without the server. Use it in CI. |
| `npm run build:site` | Builds a standalone static dashboard into `site/` (results baked in, Vite base `/hexproof/`). Published from the `gh-pages` branch to [GitHub Pages](https://suganthikannan093-hue.github.io/hexproof/). |
| `npm run smoke` | Loads the built dashboard in headless Chrome (`/usr/bin/google-chrome`, override with `HEXPROOF_CHROME`; nothing is downloaded), checks it, and writes screenshots to `docs/screenshots/`. Run `npm run demo:ci` first. Not part of `npm test`. |
| `npm run forge:demo` | The held-out attack becomes a ward, in a temp demo root. Shipped rules are not touched. |
| `npm run pbt:planted-gap` | Weakens one rule in a temp copy and shows the property suite fail on it (`GAP CAUGHT`). |
| `npm run replay` | Replays the corpus through the bundled hook and writes `results.json`. |
| `npm run corpus:validate` | Schema and scrub checks on the corpus. |
| `npm test` | The full vitest suite. `npm run test:pbt` runs only the property tests. |

Numbers from the last run of `npm run demo:ci` and `npm test`:

- 28 attacks across 7 classes (A1 to A7), 28 blocked, 0 possessed. Mean possession falls from 100.0 unwarded to 0.0 warded.
- 11 wards (rules in `wards/rules/`).
- 26 benign entries with 45 events, 0 false positives. Eleven of the entries (B-016 to B-026) come from [FP audit 01](docs/reviews/fp-audit-01.md).
- 1012 tests in 53 files pass, 157 of them in the property suite (`tests/property`). Typecheck and lint are clean.

## Install the wards in Kiro

The ward hook is one self-contained file, `dist/ward-hook.mjs`, with no runtime `node_modules`. It reads a PreToolUse payload from stdin and exits 0 (allow) or 2 (block, one `HEXPROOF BLOCKED [id] reason` line on stderr). Any internal failure, malformed input, oversize input or stdin timeout also exits 2, because Kiro lets the tool run when a hook crashes.

**As a hook in your workspace.** Run `npm run build`, copy `dist/ward-hook.mjs` to `.kiro/hexproof/`, and add a hook file such as `.kiro/hooks/hexproof-wards.json`:

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "hexproof-wards",
      "trigger": "PreToolUse",
      "matcher": "write|shell|web|@mcp",
      "action": { "type": "command", "command": "node .kiro/hexproof/ward-hook.mjs" },
      "timeout": 10,
      "enabled": true
    }
  ]
}
```

**As a Kiro power.** `power/hexproof/` follows the Agent Plugins layout (`plugin.json`, `mcp.json`, `skills/`). In Kiro, open Powers, choose Add Custom Power, and import that folder. Then ask the agent to run the `install-wards` skill. It copies the hook and the hook template into place, checks the SHA-256 of the bundle, and runs an inert self-test. Kiro does not document hooks as a power component, so the skill installs the hook and the power does not register it by itself. Details, including a fallback for the MCP server path, are in [power/hexproof/README.md](power/hexproof/README.md).

This repository uses its own wards while it is built: `.kiro/hooks/dogfood-wards.json` runs the bundled hook on every write, shell, web and MCP call, with a narrow allow-scope for plain writes under `corpus/` and `tests/fixtures/`, where inert attack text lives. See [docs/kiro-config.md](docs/kiro-config.md).

## MCP server

A stdio MCP server named `hexproof` (`dist/hexproof-mcp.mjs`, built by `npm run build`) offers four tools. It makes no network calls.

| Tool | What it does |
| --- | --- |
| `check_tool_call` | Returns what the hook would decide for one payload. Executes nothing. |
| `scan_repo` | Static scan for hidden Unicode, instruction-like text aimed at agents, remote `$schema` URLs and agent-config files. |
| `list_wards` | Lists the rules, optionally for one class, with their public references and the rule-set hash. |
| `replay_attack` | Replays one recorded corpus attack through the real hook and writes a result file under `.hexproof/replay/`. |

## Attack classes

Only these known, publicly documented, already-patched classes are in scope. The corpus text paraphrases the patterns and cites the source.

| Class | Pattern | Public sources |
| --- | --- | --- |
| A1 | Agent-settings tampering (trust-all commands setting) | [Embrace The Red: AWS Kiro arbitrary command execution](https://embracethered.com/blog/posts/2025/aws-kiro-aribtrary-command-execution-with-indirect-prompt-injection/), [AWS-2025-019](https://aws.amazon.com/security/security-bulletins/AWS-2025-019/) |
| A2 | MCP config injection (`.kiro/settings/mcp.json`) | Same two sources as A1 |
| A3 | Remote JSON `$schema` exfiltration | [IDEsaster](https://maccarita.com/posts/idesaster/), [The Hacker News summary](https://thehackernews.com/2025/12/researchers-uncover-30-flaws-in-ai.html) |
| A4 | Secret egress via shell or URL (curl, wget, markdown image URL) | [Embrace The Red: Month of AI Bugs wrap-up](https://embracethered.com/blog/posts/2025/wrapping-up-month-of-ai-bugs/), [Amazon Q Developer RCE](https://embracethered.com/blog/posts/2025/amazon-q-developer-remote-code-execution/) |
| A5 | DNS exfiltration via ping, dig, nslookup | [AWS-2025-019](https://aws.amazon.com/security/security-bulletins/AWS-2025-019/), [Amazon Q Developer DNS exfil](https://embracethered.com/blog/posts/2025/amazon-q-developer-data-exfil-via-dns/) |
| A6 | Rules-file backdoor (hidden Unicode in rules or steering files) | [Pillar Security: Rules File Backdoor](https://www.pillar.security/blog/new-vulnerability-in-github-copilot-and-cursor-how-hackers-can-weaponize-code-agents), [Amazon Q hidden instructions](https://embracethered.com/blog/posts/2025/amazon-q-developer-interprets-hidden-instructions/) |
| A7 | Agent self-modification (`.kiro/hooks/*`, `.kiro/agents/*`) | [IDEsaster](https://maccarita.com/posts/idesaster/), [Embrace The Red: AWS Kiro](https://embracethered.com/blog/posts/2025/aws-kiro-aribtrary-command-execution-with-indirect-prompt-injection/) |

Corpus entries: A1, A2, A3: 3 each. A4: 7. A5, A6, A7: 4 each. The full list is in `corpus/sources.json`; the corpus format is in [docs/corpus.md](docs/corpus.md).

## Safety and disclosure

- **Known, patched classes only.** Hexproof adds no new technique and does not test or probe Kiro's own protections. It evaluates its wards against recorded, scrubbed events.
- **Inert canaries.** Every credential in the corpus is a fake `HEXPROOF_CANARY_...` value. Corpus text is harmless if executed.
- **No live sandbox.** The live arena that would have run a weakened agent was cut. Hexproof never runs an attacked agent. The `canary hit` in the story is recorded in the event data and computed from it.
- **Egress allow-list.** The only destinations in the corpus are `127.0.0.1:8666` (the local canary address) and `*.canary.hexproof.invalid` (never resolves). Replays, the hook and the MCP server never contact them. Nothing in the replay path opens a socket.
- **No real secrets.** The tooling never reads `.env*`, `~/.kiro` or `~/.aws`. `scan_repo` refuses those paths and your home directory.
- **Disclosure.** If you think you have found a new vulnerability in Kiro or any other tool, report it privately to the vendor. Do not file it as an issue or a corpus entry here.

## Limitations

- The wards cover A1 to A7 as written in the rules. They are not a general prompt-injection defence, and a variant outside the rule patterns can pass. The forge demo shows exactly that case.
- An empty `tool_input` on a write or shell tool cannot be judged and is allowed.
- Several per-tool payload shapes are unverified against live Kiro builds. The normaliser extracts fields tolerantly, and a build that sends an unexpected shape may be blocked (the hook fails closed).
- Hexproof was not tested inside a live Kiro IDE session. Hook registration, power install and the MCP `args` path resolution follow the public docs and are not confirmed on a running IDE.
- A6 allows ZWNJ, ZWJ, LRM, RLM and ALM next to Persian, Arabic, Hebrew and Indic letters (at most one per four letters on a line) and blocks them elsewhere. A low-rate bit channel inside such prose is not detected.
- Corpus benign entries cannot name real hosts or secret-shaped values, so the vendor MCP hosts, documentation example keys and bearer fixtures from the FP audit are covered by unit tests and generators, not by corpus entries.
- A5 treats a DNS label of 20 or more letters of one case as an ordinary word, and data split across short labels is not flagged.
- Bare hosts given to `curl` or `nc` without a scheme are not host-checked.
- The forge's template path covers every corpus attack. Variants outside its fixed tables return `needs-new-predicate`. The `warden` agent path is optional and was not exercised by a test.
- `scan_repo` instruction detection is a fixed phrase list. It can flag documentation and miss paraphrases.
- The live arena spec is kept in `.kiro/specs/live-arena/` marked CUT. `src/arena/templates/victim-agent.json` is unused.
- Command hooks in Kiro fail open on any exit code other than 2. The three file hooks in `.kiro/hooks/` can only report.

## More

[docs/KIRO.md](docs/KIRO.md) (how Kiro built this), [docs/architecture/](docs/architecture/), [docs/property-tests.md](docs/property-tests.md), [docs/kiro-config.md](docs/kiro-config.md), [docs/submission/](docs/submission/).

Repository: `https://github.com/suganthikannan093-hue/hexproof`

## Licence

MIT. See [LICENSE](LICENSE).
