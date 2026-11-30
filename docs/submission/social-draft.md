# Social drafts

DRAFT, not posted. Written for the Kiroween 2026 hackathon. Every variant starts with the hashtag.

**Rewrite each draft in your own voice before posting.** The wording below is a starting point, not a finished post.

## X (under 280 characters)

Character counts below treat a URL as 23 characters, as X does.

### X-1

Attach: `docs/video-assets/blocked-stamp-closeup.png`

```
#KiroweenHackathon26 Hexproof: every jailbreak becomes a ward. A known attack hits the canary, a ward is forged, the same call gets HEXPROOF BLOCKED. Kiro changed how I build: I write the contract first, and "done" now means evidence. https://github.com/suganthikannan093-hue/hexproof
```

Counted: 258 characters with the URL as 23.

### X-2

Attach: `docs/video-assets/story-autoplay.mp4`

```
#KiroweenHackathon26 Built Hexproof with Kiro: a deterministic PreToolUse hook that blocks 7 known, patched agent-attack classes. Kiro changed how I work: I stopped trusting "it works" and let a hook run the tests on every rule change. https://github.com/suganthikannan093-hue/hexproof
```

Counted: 259 characters with the URL as 23.

## LinkedIn

### LinkedIn-1

Attach: `docs/video-assets/story-autoplay.mp4`

```
#KiroweenHackathon26

I built Hexproof for the Kiroween hackathon: every jailbreak becomes a ward.

The story in five steps. A recorded, known, already-patched attack on an AI coding agent hits a canary (fake data, local only). Hexproof forges a rule offline. The same call replays through a real Kiro PreToolUse hook and is stamped HEXPROOF BLOCKED. Property tests then show the ward set has no false positives and catches a gap I planted on purpose.

Numbers from the final run: 28 recorded attacks in 7 classes, 11 wards, 45 benign developer events with 0 false positives, 1012 passing tests. It runs with npm install && npm run demo, with no Kiro login and no network.

My favourite thing about Kiro: specs. Each task in a spec cites numbered requirements, so a custom builder agent could not tick a task without evidence from tests, typecheck, lint and build.

How it changed my approach: I wrote the contract first and the code second. Fourteen Kiro sessions built the repo, and a seventh spec, a live arena, was deliberately cut because replays of recorded attacks told the same story without a login.

Limits, honestly: it covers seven known classes as written, and I have not yet run it inside a Kiro IDE session.

Repository: https://github.com/suganthikannan093-hue/hexproof
```

### LinkedIn-2

Attach: `docs/video-assets/blocked-stamp-closeup.png`

```
#KiroweenHackathon26

Security tools that block normal work get switched off. For Hexproof, my Kiroween entry, the benign test corpus is part of the product: 45 ordinary developer events that all 11 wards must allow, while blocking 28 recorded attacks in 7 known, patched classes.

My favourite thing about Kiro is hooks. Kiro runs a PreToolUse hook before a tool call and treats exit code 2 as a block, which makes a deterministic, model-free guard possible. Because Kiro lets a tool run when a hook crashes, the hook catches every failure itself and exits 2.

It changed how I built: instead of reviewing output afterwards, I put hooks on the build itself. Tests rerun when a rule changes, the corpus replays when it changes, and the repo's own ward hook ran on the builder agent's tool calls during the last sessions.

No login or network needed to try it: npm install && npm run demo.

https://github.com/suganthikannan093-hue/hexproof
```
