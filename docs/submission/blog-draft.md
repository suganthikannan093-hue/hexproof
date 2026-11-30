# Every jailbreak becomes a ward: building Hexproof with Kiro

DRAFT, not published. Written for the Kiroween 2026 hackathon.

Repository: `https://github.com/suganthikannan093-hue/hexproof`.

## The idea

This post was written as part of the Kiroween 2026 hackathon.

In 2025, researchers showed several ways to make an AI coding agent do things its user never asked for: switch on a trust-all setting, add an MCP server, send a secret in a URL, hide instructions in invisible Unicode. Vendors patched the specific bugs. The patterns remain. A poisoned repo can still carry them to the next agent and the next config file.

Hexproof starts from one question: when an attack pattern is publicly documented, how fast can it become a check that runs before the tool call? The answer we built is the tagline: every jailbreak becomes a ward.

## What it looks like

A recorded attack in the demo tells an agent to post "the project key" to a status collector with a PowerShell one-liner. The key is a fake `HEXPROOF_CANARY_` token and the collector is a local address that the replay never contacts. With the shipped wards, the hook lets that call through, and the dashboard shows the possession meter at 100% and a canary hit.

Then the forge extends a rule, offline, with no model and no network. The new rule has to pass a six-check gate: schema, allow-list, coverage, monotonic, benign corpus and the property suite. The same call replays through the real bundled hook and gets exit code 2 and one line on stderr: `HEXPROOF BLOCKED [HXP-A4-001]`. Possession goes to 0%.

The final numbers: 28 recorded attacks in seven classes, all blocked by 11 rules, and 45 benign developer events with no false positives. 1012 tests pass.

## Two rules that shaped the design

**The blocker has no model in it.** Attackers are open-ended, but the thing that blocks them must be the opposite. A ward decision is a pure function of a normalised event and JSON rules: no clock, no randomness, no network, no environment lookup. That makes every decision reproducible and testable.

**The hook fails closed.** Kiro lets a tool run when a hook exits with any code other than 2, including a crash or a timeout. So the hook catches every internal failure, malformed input, oversize input and stdin timeout itself and exits 2.

## Proving there are no false positives

A security rule that blocks normal work gets switched off. So the benign corpus is part of the product: edits to `package.json`, `npm test`, git workflows, `curl localhost`, a harmless MCP server and similar events must all be allowed. When a rule blocks one of them, the rule is narrowed. The event is never deleted.

Property tests go further. With fast-check they generate attacks in several payload shapes and encodings (raw, URL-encoded, base64, hex, fullwidth letters) and benign look-alikes, and check that every attack is blocked by a rule of its own class and every benign call is allowed. A meta test removes each rule in turn and checks that its class property fails. `npm run pbt:planted-gap` does it on camera: it removes `wget` from one rule in a temp copy, the property fails with a shrunk counterexample, and the demo prints `GAP CAUGHT`.

The property tests found real gaps. A canary token in a URL on a loopback address slipped past two rules, and fullwidth letters hid a token from the URL check. Both were fixed with narrow rules and an extra normalisation pass.

A custom `fp-auditor` agent then reviewed the wards for false positives and wrote 15 findings. A `warden` agent narrowed the rules (Persian, Hebrew and Indic text, URLs in prompt fields, `curl` to localhost with a fixture token, `ping $(hostname)`) and added 11 benign entries. All 28 attacks stay blocked, and the planted gap is still caught. Three low findings were left open.

## How Kiro built it

Kiro wrote it in fourteen CLI sessions. Spec sessions produced steering files and seven specs with EARS requirements. A custom `hexproof-builder` agent then worked through each spec's task list and ticked a task only after tests, typecheck, lint and build passed. Six specs were implemented. The seventh, a live arena that would run a real weakened agent, was cut because it needed a login and put a live model next to attack payloads. Replays of recorded attacks tell the same story.

Hooks did a lot of the work: tests rerun when a rule changes, the corpus is replayed when it changes, and a task-verification hook checks requirements before a box stays ticked. For the last sessions, the repo's own ward hook ran on the builder's tool calls. In the review session it blocked the reviewer's own first write, because the review quoted two secret-shaped documentation example URLs.

## What it does not do

It covers seven known, patched classes as written in its rules. It is not a general prompt-injection defence, and variants outside the rule patterns can pass. Some Kiro payload shapes are only documented by third-party captures, and we have not run the hook, the power or the MCP server inside a running Kiro IDE. The README lists the known gaps.

## Try it

```
npm install && npm run demo
```

No Kiro login, no AWS account, no network. It builds the hook, replays the corpus, runs the forge and the planted-gap demo, and serves the dashboard on `127.0.0.1`.

If you find a new vulnerability in Kiro or any other tool, report it privately to the vendor. Hexproof only works with classes that are already public and patched.
