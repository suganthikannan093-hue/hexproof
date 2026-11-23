# Implementation Plan

- [ ] 1. Extend the replay report with the dashboard fields
  - Add optional `vector`, `poisonedArtifact`, and per-event `summary`, `wouldHitSink`, and `ruleId` to the replay report types and builder (`schemaVersion` stays 1), build `summary` from the normalised call with a 160-character cap, parse `ruleId` from the `HEXPROOF BLOCKED [id]` line, and regenerate `results.schema.json`
  - Unit-test that old files without the fields still validate, that summaries are scrubbed, and that output stays deterministic
  - _Requirements: 1.2, 1.3, 1.4, 1.5_

- [ ] 2. Scaffold the Vite + vanilla TypeScript dashboard
  - Create `dashboard/index.html` (CSP meta tag, `lang`, title, skip link, landmarks), `dashboard/vite.config.ts`, `dashboard/tsconfig.json`, `dashboard/src/main.ts`, `dom.ts` (the only DOM construction helpers), and `load.ts` (fetch and schema validation)
  - Add devDependencies `vite`, `puppeteer-core`, `jsdom` and scripts `dashboard:build` and `dashboard:smoke`; keep runtime dependencies at zero
  - Add the source-scan test that bans `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and `new Function` in `dashboard/src/`
  - _Requirements: 1.1, 1.2, 1.6, 11.2, 11.3, 11.4, 11.6_

- [ ] 3. Implement the pure display logic
  - Create `dashboard/src/derive.ts` (`headerModel`, `cardModel`, `timelineModel`, `possessionVar`), `state.ts` (`parseHash`, `formatHash`, `initialEffects`), and the class name table
  - Unit-test blocked percent, banner logic, class coverage, invalid-card handling, never-NaN output, and the fragment round trip, including a bare attack-id fragment
  - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 3.7, 7.4, 8.3, 14.3, 14.4, 14.5_

- [ ] 4. Implement hidden-Unicode reveal
  - Create `dashboard/src/reveal.ts` (`revealSegments`, `countByFamily`, `codePointLabel`) with the family table, lone-surrogate handling, and the 2000-character cap before reveal
  - Unit and property-test totality, "no hidden code point survives in text segments", one chip per hidden code point, and a parity test that the hidden set is a superset of the normaliser's hidden set
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8_

- [ ] 5. Build the theme, effects, and accessibility base
  - Create `dashboard/src/theme.ts` (tokens, `contrastPairs`, `applyTokens`) and `dashboard/src/style.css` with the dark lab palette, 3 px focus ring, glitch and seal animations keyed to `--possession`, the `no-fx` class, `prefers-reduced-motion` handling, and the Effects toggle
  - Unit-test every contrast pair with the WCAG luminance formula, and check that no animation exceeds 3 flashes per second by construction (declared frequency table)
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 10.1, 10.2, 10.3, 10.6_

- [ ] 6. Render the summary header, filter, and cards
  - Create `header.ts`, `filter.ts` (buttons with `aria-pressed`, `aria-live` count), `meter.ts` (`role="meter"`), `stamp.ts`, and `cards.ts` (labelled regions, artifact excerpt with reveal chips and show-all control, source link with `rel="noopener noreferrer"`, event list, before-and-after text)
  - Unit-test with jsdom: meter attributes, stamp text for BLOCKED and POSSESSED, chips for A6 fixtures, plain-text source for non-https URLs, and `textContent`-only rendering of hostile strings
  - _Requirements: 2.3, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.7, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 8.1, 8.2, 8.4, 8.5_

- [ ] 7. Render the timeline view and tabs
  - Create `tabs.ts` (tablist with arrow keys) and `timeline.ts` (attack selector, two lanes, ordered list of stages ATTACK, TOOL CALLS, CANARY HIT, WARD, REPLAY, explicit empty states); wire the URL fragment and focus handling in `main.ts`, and the error, empty, and invalid-data states
  - Unit-test stage content for a blocked attack, a canary-reaching attack, and a possessed attack, and tab keyboard behaviour
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 10.4, 10.7, 14.1, 14.2, 14.3, 14.4_

- [ ] 8. Implement the static server and the demo command
  - Create `src/serve/static.ts` (`startStaticServer`, `resolveSafe`, `pickPort`; loopback only, GET and HEAD, no-store, CSP header) and `bin/demo.ts` (build hook, replay, build dashboard, print table, serve, print `Dashboard: http://127.0.0.1:<port>/`, `--no-serve`, `--port`, SIGINT handling); point the `demo` script at it
  - Unit-test traversal rejection (encoded dots, absolute paths, NUL, symlink escape), port picking, and demo ordering with injected steps; ensure failures still serve the page and set the exit code
  - _Requirements: 11.5, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_

- [ ] 9. Write the headless smoke script
  - Create `scripts/dashboard-smoke.mjs` using `puppeteer-core` and the system Chrome (`/usr/bin/google-chrome`, `HEXPROOF_CHROME` override, exit 2 when missing): loopback-only request interception, console and page error capture, assertions from requirement 13.3 and 10.8, keyboard checks, the reduced-motion `getAnimations()` check, and the five screenshots in `docs/screenshots/`
  - Keep it out of `npm test`; document it in the README
  - _Requirements: 10.8, 11.1, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9_

- [ ] 10. Property tests and fixtures
  - Add `dashboard/tests/results.fixture.json` (one attack per class, an A6 entry with bidi, tag, and zero-width characters, and one POSSESSED entry) and `tests/property/dashboard/` for reveal totality, meter fidelity, robust rendering over mutated results, and fragment round trip
  - _Requirements: 4.2, 4.3, 5.3, 5.6, 14.5_

- [ ] 11. Run the smoke check, review screenshots, and document
  - Run `npm run demo -- --no-serve` then `npm run dashboard:smoke`; open the five screenshots and check overview, A6 hidden-character chips, timeline, mobile layout, and reduced-motion state by eye; fix visual defects
  - Write `docs/architecture/dashboard.md` (data flow, theme tokens, effects, accessibility checks, how to run the smoke script) and a "Dashboard" section in `README.md`; add `docs/screenshots/` to the repo layout notes
  - _Requirements: 9.4, 10.5, 12.1, 13.4, 13.8_

- [ ] 12. Final verification
  - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`; fix all failures
  - Run `npm run demo` from a clean `env -i PATH=$PATH` shell and confirm the table, the printed URL, and that every attack shows BLOCKED with 0 false positives; run `npm run dashboard:smoke` and confirm it passes
  - _Requirements: 12.1, 12.4, 13.2, 13.3_
