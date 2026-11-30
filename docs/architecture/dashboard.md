# Dashboard

`dashboard/` is a static Vite + vanilla TypeScript app. It has no runtime dependency and makes no request outside its own origin.

## Data flow

```
npm run demo
  build hook (dist/ward-hook.mjs)
  replay corpus through the real hook   -> dashboard/public/results.json
  forge demo (held-out attack -> ward)  -> dashboard/public/forge-demo.json
  planted-gap property demo             -> dashboard/public/planted-gap.json
  vite build                            -> dashboard/dist
  static server on 127.0.0.1 (4173..4190), prints "Dashboard: http://127.0.0.1:<port>/"
```

The page fetches `./results.json` (required, validated against `results.schema.json`), and `./forge-demo.json` and `./planted-gap.json` (optional; a missing file hides that section). The three files are generated and git-ignored.

`npm run demo:ci` runs the same steps without the server. `npm run demo -- --port <n>` picks a port. If the replay reports a possessed attack or a false positive, the demo still builds and serves, then exits non-zero.

## Views

- **Story** (top of the page): held-out attack, unwarded call, canary hit (possession meter to the recorded score), the forged rule JSON (lines added by the forge are marked with `+`), then the same call replayed and stamped `HEXPROOF BLOCKED [rule-id]`. Step with the buttons, Left and Right arrows, Home and End. `?autoplay=1` plays it by itself (`&ms=<250..20000>` sets the step time) and stops on the last step. Every number comes from `forge-demo.json`.
- **Summary header**: attacks, classes `n/7`, blocked percent, benign false positives, mean possession, hook and rule-set hashes.
- **Planted-gap result**: one rule is weakened in a temp copy, the attack property must fail on it (shrunk counterexample shown) and pass on the shipped rules.
- **Cards** and **Timeline** (tablist): one card per attack with revealed artifact text, possession meters, stamp and events; the timeline walks one attack through attack, tool calls, canary hit, ward, replay in an unwarded and a warded lane.

State lives in the URL fragment: `#view=timeline&class=A6&attack=<id>`. A bare `#<attack id>` scrolls to and focuses that card.

## Safety by construction

- All strings are untrusted. The only DOM helper is `dom.ts` (`createElement`, `textContent`, text nodes). A test scans `dashboard/src/` for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `DOMParser`, and `http(s)://` literals.
- Hidden characters in artifacts (bidi, tag, zero-width, control) are replaced by labelled chips (`reveal.ts`). A parity test checks that the dashboard set covers every code point the normaliser hides.
- The page has a CSP `<meta>` tag, and the local server sends the same policy as a header. The server binds `127.0.0.1`, serves only `dashboard/dist`, rejects traversal and symlink escapes, and sends `Cache-Control: no-store`.

## Theme, effects, accessibility

- Tokens are defined in `theme.ts` and mirrored as CSS custom properties in `style.css`. A unit test computes WCAG contrast for every pair in `contrastPairs` and checks the mirror.
- Effects are a function of the data. `--possession` (0 to 1) is set per card from the unwarded score and scales the title glitch and the left border width. A blocked attack shows a calm sealed pane. A possessed attack pulses. The stamp animation plays once. No animation is faster than 2 Hz.
- `prefers-reduced-motion: reduce` or the Effects toggle adds `no-fx` and disables all animation. Text and numbers are identical with effects on or off.
- Focus ring is 3 px. Blocked, possessed, and hidden-character families differ by text, shape, and border style as well as color. There is one `h1`, landmarks, a skip link, and no horizontal scroll at 320 px.

## Smoke script

`npm run smoke` (alias `npm run dashboard:smoke`) runs `scripts/dashboard-smoke.mjs` against `dashboard/dist` with the system Chrome (`/usr/bin/google-chrome`, override with `HEXPROOF_CHROME`; `HEXPROOF_CHROME_NO_SANDBOX=1` for containers). It downloads no browser, exits 2 if Chrome is missing, 1 if a check fails, 0 otherwise. It is not part of `npm test`.

It fails on any console error, page error, failed request, or non-loopback request. It checks landmarks, names, the CSP, summary numbers against `results.json`, one card per attack with a matching stamp, rule ids, meter values, A6 chips, the story (buttons, keys, CANARY HIT, rule JSON, BLOCKED stamp, autoplay), filters, tabs, the effects toggle, 320 and 390 px widths, and that `document.getAnimations()` is empty under emulated reduced motion.

Screenshots go to `docs/screenshots/`: `story-1-attack.png` to `story-5-blocked.png`, `01-overview.png`, `summary.png`, `planted-gap.png`, `02-card-a6-hidden-unicode.png`, `06-card-a4-unwarded.png` (high meter), `07-card-a4-blocked.png`, `03-timeline.png`, `04-mobile.png`, `05-reduced-motion.png`. They contain only scrubbed corpus data.
