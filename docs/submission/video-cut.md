# Judging video: build notes

Status: the final cut exists (2:34, 1920x1080 H.264, AAC), with the owner's Kiro IDE clips. Not uploaded yet; the YouTube link will be added to `devpost.md` after upload.

- Narration: OpenAI `gpt-4o-mini-tts`, stock voice `marin`. No music. Two short low "thump" sounds on the stamp moments are synthesized with ffmpeg.
- Footage is real screen recording: the live offline dashboard at https://suganthikannan093-hue.github.io/hexproof/ (headful Chrome in Xvfb, captured with ffmpeg), and terminal runs of `npm run forge:demo`, `npm run pbt:planted-gap` and `npm run demo` (asciinema, rendered with agg). Every number on screen comes from those runs.
- 1:31 to 2:22 uses the owner's three Kiro IDE screen recordings (no audio, narration describes only what they show; the save-hook clip is sped up 1.2x and labelled).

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
| 1:31 | Kiro IDE: the ward-engine spec, requirements, design and task list with tasks complete |
| 1:47 | Kiro IDE: Kiro appends a blank line to `wards/rules/hxp-a4-001.json`; `secret-guard` runs on the read and the edit triggers `pbt-on-ward-change` |
| 2:05 | Kiro IDE: hooks panel, `hexproof` MCP server connected (4 tools), Powers panel |
| 2:22 | Terminal: `npm run demo` (2x), then the end card |
