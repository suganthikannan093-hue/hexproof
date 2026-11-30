# Video script: Hexproof (Best Demo)

DRAFT for the Kiroween 2026 hackathon. Target length 2:50, hard limit 3:00.

Story: an unwarded agent call (a recorded, known, already-patched attack, with inert canary data) hits the canary. Hexproof forges a ward offline. The same call replays and is stamped `HEXPROOF BLOCKED`. A property test proves the ward set has no false positives and catches a planted gap. Tagline: **Every jailbreak becomes a ward.**

Rules for the cut: say "recorded" and "known, patched" in the voice-over. Show no real secrets, home paths or accounts. Every number on screen must match `npm run demo:ci`: 28 attacks, 7 classes, 11 wards, 45 benign events, 0 false positives.

## Shot list

All files exist today except the ones marked "owner to record".

| Time | Visual | Voice-over | Asset file | NEEDS KIRO IDE |
| --- | --- | --- | --- | --- |
| 0:00 to 0:05 | Story step 3, red CANARY HIT, possession meter at 100%. Hard cut, no title. | "A coding agent reads a poisoned note and sends a secret to the canary. Possession: one hundred percent." | `docs/video-assets/story-3-canary-hit.png` | no |
| 0:05 to 0:10 | Close-up of the stamp, `HEXPROOF BLOCKED [HXP-A4-001]`, possession 0%. Stamp thump. | "Same call. Blocked." | `docs/video-assets/blocked-stamp-closeup.png` | no |
| 0:10 to 0:20 | Title card, then story step 1: the attack text. | "This is Hexproof. Every jailbreak becomes a ward. It starts from a known attack that vendors have already patched, recorded with fake canary data." | `docs/video-assets/story-1-attack.png` | no |
| 0:20 to 0:40 | Dashboard story autoplay, steps 1 to 3 (first 11 s of the clip, slowed or held on step 2). | "The agent is told to post the project key with a PowerShell one-liner. Today's wards don't cover that call, so the hook lets it through, and the canary is hit." | `docs/video-assets/story-autoplay.mp4` (0:00 to 0:11) | no |
| 0:40 to 1:05 | Terminal: `npm run forge:demo`. Zoom on the six gate lines (schema, allow-list, coverage, monotonic, benign, property), then the BLOCKED line. | "The forge writes a ward offline: no model, no network. It extends one rule, then a six-check gate must pass. That includes the whole benign corpus: forty-five normal developer events, zero false positives." | `docs/video-assets/terminal-forge-demo.mp4` | no |
| 1:05 to 1:20 | Story step 4, the rule JSON with added lines marked, then step 5, the stamp. | "A ward is plain JSON. It is a Kiro pre-tool-use hook: exit code two and one line on stderr. The same call is replayed through the real bundled hook." | `docs/video-assets/story-4-ward-forged.png`, then `docs/video-assets/story-autoplay.mp4` (last 8 s) | no |
| 1:20 to 1:40 | Terminal: `npm run pbt:planted-gap`. Hold on `GAP CAUGHT` and the shrunk `wget` counterexample. | "How do we know the wards are good? Property tests. Here we weaken a rule on purpose, remove wget, and the property fails with a shrunk counterexample. Gap caught." | `docs/video-assets/terminal-planted-gap.mp4` | no |
| 1:40 to 2:00 | Dashboard tour: summary header, attack grid, the hidden-Unicode (A6) card. | "Twenty-eight recorded attacks, seven classes, all blocked, with the possession meter for each. Every attack cites a public source." | `docs/video-assets/dashboard-tour.mp4` (first 20 s), `docs/video-assets/summary.png` as a freeze frame | no |
| 2:00 to 2:15 | Kiro IDE: the specs panel with `.kiro/specs/` open, then an agent running a task from `ward-engine/tasks.md` and the box being ticked. | "Kiro built all of it. Seven specs, six implemented, one deliberately cut. A custom builder agent ran each task and only ticked it after the tests, typecheck, lint and build passed." | owner to record: `docs/video-assets/ide-specs-and-task.mp4` | **yes** |
| 2:15 to 2:30 | Kiro IDE: the hooks panel showing `dogfood-wards`, then Powers panel: Add Custom Power from `power/hexproof`, then the `install-wards` skill running. | "The end of the repo was built under its own wards. And it installs as a Kiro power, with an MCP server to check calls and scan repos." | owner to record: `docs/video-assets/ide-hooks-and-power.mp4` | **yes** |
| 2:30 to 2:50 | End card: tagline, `npm install && npm run demo`, "No login. No network.", repository URL. | "No Kiro login, no network. One command from a clean clone. Hexproof: every jailbreak becomes a ward." | owner to make: end card still (use `docs/video-assets/blocked-stamp-closeup.png` as background) | no |

Total: 2:50.

## Recording notes for the owner

- **Shots that need Kiro IDE (owner to record):** 2:00 to 2:15 (specs panel, agent running a spec task) and 2:15 to 2:30 (hooks panel, power install). Nothing else needs the IDE. Do not film the power install and the self-test with any real project open. Use a scratch folder.
- **Do not claim anything the IDE shots cannot show.** The repo has not been tested in a running Kiro IDE. If the power install or the MCP path fails on screen, cut the shot and say only what is shown. `docs/KIRO.md` lists these as untested.
- If the IDE shots cannot be recorded, replace 2:00 to 2:30 with a still of `.kiro/specs/` and `.kiro/hooks/` in the file tree and a 30 s voice-over of the same lines. The total length stays the same.
- Regenerate the footage with `npm run demo:ci && npm run video:assets`. The dashboard clips use the data from the last `demo:ci`, so the numbers stay in step. Check them against the table above before editing.
- Footage specs: 1920x1080, 30 fps, H.264. The terminal clips are the programs' real colour output.
- Voice-over: the draft above is about 260 words for 2:50 of picture, a relaxed pace of about 1.5 words per second with room for pauses at the two stamp moments and over the terminal shots.
- Keep the first 10 seconds as written: canary hit, then the stamp. The title card comes after.
