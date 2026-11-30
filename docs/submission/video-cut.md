# Judging video: build notes

Status: a preview cut exists (2:33, 1920x1080 H.264, AAC). Not uploaded yet; the YouTube link will be added to `devpost.md` after upload.

- Narration: OpenAI `gpt-4o-mini-tts`, stock voice `marin`. No music. Two short low "thump" sounds on the stamp moments are synthesized with ffmpeg.
- Footage is real screen recording: the live offline dashboard at https://suganthikannan093-hue.github.io/hexproof/ (headful Chrome in Xvfb, captured with ffmpeg), and terminal runs of `npm run forge:demo`, `npm run pbt:planted-gap` and `npm run demo` (asciinema, rendered with agg). Every number on screen comes from those runs.
- 1:31 to 2:21 is reserved for the owner's three Kiro IDE clips (`ide-specs-panel`, `ide-save-hook-ward-change`, `ide-hooks-and-power`; see `video-script.md`). Until they exist, the preview fills that slot with the repo's `.kiro/` specs and hooks, `power/hexproof`, `docs/kiro-logs` and the hook's real test command, labelled on screen as temporary fill and not as the Kiro IDE.

| Time | Shot |
| --- | --- |
| 0:00 | Live dashboard, story step 3: CANARY HIT, possession 100% |
| 0:06 | Close-up: `HEXPROOF BLOCKED [HXP-A4-001]` |
| 0:10 | Title card, then dashboard header and story step 1 |
| 0:21 | Story steps 2 and 3 (unwarded call, canary hit) |
| 0:33 | Terminal: `npm run forge:demo`, then a zoom on the six-check gate and BLOCKED |
| 0:52 | Story steps 4 and 5: forged rule JSON, replay BLOCKED |
| 1:06 | Terminal: `npm run pbt:planted-gap`, GAP CAUGHT |
| 1:19 | Dashboard tour: summary, attack grid, an A6 hidden-Unicode card |
| 1:31 | Kiro IDE: specs (owner clip) |
| 1:49 | Kiro IDE: save `wards/rules/hxp-a4-001.json`, `pbt-on-ward-change` runs the tests (owner clip) |
| 2:05 | Kiro IDE: hooks panel and the Hexproof power (owner clip) |
| 2:21 | Terminal: `npm run demo` (2x), then the end card |
